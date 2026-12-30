// Keeps the player's photo as sharp as possible.
// Used only when the file is bigger than the 2 MB server limit: first lower JPEG quality at FULL resolution,
// and only shrink the pixel size as a last resort.
const toBlob = (canvas, q) => new Promise((r) => canvas.toBlob(r, "image/jpeg", q));

export async function compressImage(file, maxBytes) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  let scale = 1;

  for (let attempt = 0; attempt < 8; attempt++) {
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.fillStyle = "#ffffff"; // PNG transparency -> white
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);

    for (const q of [0.95, 0.9, 0.85, 0.8, 0.75, 0.7]) {
      const blob = await toBlob(canvas, q);
      if (blob && blob.size <= maxBytes) {
        bitmap.close?.();
        return new File([blob], "player.jpg", { type: "image/jpeg" });
      }
    }
    scale *= 0.85; // still too big at quality 0.7 -> reduce size slightly and retry
  }
  bitmap.close?.();
  throw new Error("too-large");
}

// Opens an image in the most tolerant way: createImageBitmap first, then a plain <img> element
// (some browsers / files only decode one of the two). `src` is a File/Blob or an https URL.
async function decodeImage(src) {
  const isUrl = typeof src === "string";
  if (!isUrl) {
    for (const opts of [{ imageOrientation: "from-image" }, undefined]) {
      try {
        const bmp = await createImageBitmap(src, opts);
        return { w: bmp.width, h: bmp.height, draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h), close: () => bmp.close?.() };
      } catch { /* try the next way */ }
    }
  }
  const url = isUrl ? src : URL.createObjectURL(src);
  const img = new Image();
  if (isUrl) img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.src = url;
  try { await img.decode(); }
  catch {
    if (!isUrl) URL.revokeObjectURL(url);
    throw new Error("The image could not be decoded");
  }
  return { w: img.naturalWidth, h: img.naturalHeight, draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h), close: () => { if (!isUrl) URL.revokeObjectURL(url); } };
}

// Small copy for the public website (a 2 MB original would be downloaded by every viewer).
// type: keep PNG for logos (transparency) or JPEG for photos. `file` may be a File/Blob or an image URL.
export async function resizeImage(file, maxSide = 640, { type = "image/jpeg", quality = 0.82 } = {}) {
  const src = await decodeImage(file);
  const scale = Math.min(1, maxSide / Math.max(src.w, src.h));
  const w = Math.max(1, Math.round(src.w * scale));
  const h = Math.max(1, Math.round(src.h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  if (type === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, w, h); }
  src.draw(ctx, w, h);
  src.close();
  const blob = await new Promise((r) => canvas.toBlob(r, type, quality));
  if (!blob) throw new Error("resize-failed");
  return new File([blob], type === "image/png" ? "image.png" : "image.jpg", { type });
}
export const makeThumb = (file) => resizeImage(file, 640, { type: "image/jpeg", quality: 0.82 });
export const CACHE_1Y = "31536000"; // file names are unique, so browsers may keep them for a year
