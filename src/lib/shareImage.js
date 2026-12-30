// Draws shareable pictures (final squads / highlights) on a canvas, so they can be saved or sent to WhatsApp.
import { photoOf, ROLE_KN, POINTS, SQUAD } from "./auction";

const FONT = '"Noto Sans Kannada","Poppins",sans-serif';
const GOLD = "#FFBC0D";

const bust = (u) => (u.startsWith("http") ? u + (u.includes("?") ? "&" : "?") + "cors=1" : u); // avoids a cached non-CORS copy
const loadImg = (url) => new Promise((res) => {
  if (!url) return res(null);
  const i = new Image();
  i.crossOrigin = "anonymous";
  i.onload = () => res(i);
  i.onerror = () => res(null);
  i.src = bust(url);
});

async function ensureFonts(text) {
  try {
    await Promise.all([
      document.fonts.load('700 40px "Noto Sans Kannada"', text),
      document.fonts.load('900 40px "Noto Sans Kannada"', text),
      document.fonts.load('800 40px "Poppins"', "0123456789 ABCabc"),
    ]);
  } catch { /* the system font is used */ }
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function contain(ctx, img, x, y, w, h) {
  const s = Math.min(w / img.width, h / img.height);
  const dw = img.width * s, dh = img.height * s;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}
function fit(ctx, text, maxW, size, weight = 800, min = 14) {
  let s = size;
  for (; s > min; s -= 2) { ctx.font = `${weight} ${s}px ${FONT}`; if (ctx.measureText(text).width <= maxW) break; }
  ctx.font = `${weight} ${s}px ${FONT}`;
  return s;
}
function text(ctx, t, x, y, maxW, size, { weight = 800, color = "#fff", align = "left", min = 14 } = {}) {
  let str = String(t ?? "");
  fit(ctx, str, maxW, size, weight, min);
  while (str.length > 1 && ctx.measureText(str).width > maxW) str = str.slice(0, -1);
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = "alphabetic";
  ctx.fillText(str, x, y);
}
function background(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#3b1a09"); g.addColorStop(0.55, "#1c1010"); g.addColorStop(1, "#120d17");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const r = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, W * 0.9);
  r.addColorStop(0, "rgba(196,81,11,.95)"); r.addColorStop(1, "rgba(196,81,11,0)");
  ctx.fillStyle = r; ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = 14; ctx.strokeStyle = GOLD; rr(ctx, 7, 7, W - 14, H - 14, 34); ctx.stroke();
  ctx.lineWidth = 3; ctx.strokeStyle = "#FFE08A"; rr(ctx, 24, 24, W - 48, H - 48, 26); ctx.stroke();
}
const toBlob = (canvas) => new Promise((res) => canvas.toBlob(res, "image/png"));
const photoBox = (ctx, img, x, y, w, h, fallback = "") => {
  ctx.fillStyle = "#0b0f1f"; rr(ctx, x, y, w, h, 18); ctx.fill();
  ctx.save(); rr(ctx, x, y, w, h, 18); ctx.clip();
  if (img) contain(ctx, img, x, y, w, h);
  else { ctx.fillStyle = "#FFD25A"; ctx.font = `800 ${Math.min(w, h) * 0.4}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(fallback, x + w / 2, y + h / 2); }
  ctx.restore();
  ctx.lineWidth = 4; ctx.strokeStyle = GOLD; rr(ctx, x, y, w, h, 18); ctx.stroke();
};

// ---------------- final squad of one team ----------------
export async function squadImageBlob(team, st) {
  const sample = [team.team_name, team.icon_player, ...st.bought.map((p) => p.full_name), "ಮಾಣಿ ಟ್ರೋಫಿ ಐಕಾನ್ ಆಟಗಾರ ಉಳಿದ ಪಾಯಿಂಟ್ಸ್ ಖರ್ಚು ಆಟಗಾರರು ತಂಡ ವಿಕೆಟ್‌ಕೀಪರ್ ಬ್ಯಾಟ್ಸ್‌ಮನ್ ಬೌಲರ್ ಆಲ್‌ರೌಂಡರ್"].join(" ");
  await ensureFonts(sample);
  const [logo, icon, ...ph] = await Promise.all([
    loadImg(team.logo_url), loadImg(team.icon_photo_url),
    ...Array.from({ length: SQUAD }, (_, i) => loadImg(photoOf(st.bought[i]))),
  ]);
  const W = 1080, H = 1350;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  background(ctx, W, H);

  // header
  ctx.fillStyle = "#fff"; rr(ctx, 60, 60, 170, 170, 26); ctx.fill();
  ctx.lineWidth = 5; ctx.strokeStyle = GOLD; rr(ctx, 60, 60, 170, 170, 26); ctx.stroke();
  if (logo) contain(ctx, logo, 70, 70, 150, 150); else { ctx.fillStyle = "#111"; ctx.font = `800 80px ${FONT}`; ctx.textAlign = "center"; ctx.fillText("🏏", 145, 165); }
  text(ctx, "ಮಾಣಿ ಟ್ರೋಫಿ 2027", 260, 112, 560, 38, { color: "#FFD25A", weight: 700 });
  text(ctx, team.team_name, 260, 190, 560, 70, { weight: 900 });
  ctx.fillStyle = "#DA291C"; ctx.beginPath(); ctx.arc(940, 145, 78, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 6; ctx.strokeStyle = "#FFE08A"; ctx.stroke();
  text(ctx, "ತಂಡ", 940, 118, 100, 28, { align: "center", weight: 700 });
  text(ctx, String(team.slot), 940, 180, 100, 64, { align: "center", weight: 900 });

  // icon player
  ctx.fillStyle = "rgba(255,188,13,.18)"; rr(ctx, 60, 260, W - 120, 270, 30); ctx.fill();
  ctx.lineWidth = 3; ctx.strokeStyle = "#FFD25A"; rr(ctx, 60, 260, W - 120, 270, 30); ctx.stroke();
  photoBox(ctx, icon, 90, 280, 190, 230, "⭐");
  text(ctx, "⭐ ಐಕಾನ್ ಆಟಗಾರ", 320, 360, 680, 38, { color: "#FFD25A", weight: 700 });
  text(ctx, team.icon_player || "—", 320, 450, 680, 74, { weight: 900 });

  // 8 players
  const cw = 237, ch = 310, gap = 20, x0 = 60, y0 = 560;
  for (let i = 0; i < SQUAD; i++) {
    const p = st.bought[i];
    const x = x0 + (i % 4) * (cw + gap), y = y0 + Math.floor(i / 4) * (ch + gap);
    ctx.fillStyle = "rgba(255,255,255,.1)"; rr(ctx, x, y, cw, ch, 22); ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,210,90,.7)"; rr(ctx, x, y, cw, ch, 22); ctx.stroke();
    photoBox(ctx, ph[i], x + 12, y + 12, cw - 24, 200, p ? "" : "?");
    text(ctx, p ? p.full_name : "—", x + cw / 2, y + 245, cw - 20, 26, { align: "center", min: 15 });
    text(ctx, p ? `${ROLE_KN[p.role] || ""} · ${p.sold_price}` : "", x + cw / 2, y + 285, cw - 20, 22, { align: "center", color: "#FFD25A", weight: 700, min: 14 });
  }

  // footer
  ctx.fillStyle = GOLD; rr(ctx, 60, 1245, W - 120, 78, 24); ctx.fill();
  text(ctx, `ಆಟಗಾರರು: ${st.count + 1}/${SQUAD + 1}`, 190, 1295, 280, 30, { color: "#111", align: "center", weight: 800 });
  text(ctx, `ಖರ್ಚು: ${st.spent}`, 540, 1295, 280, 30, { color: "#111", align: "center", weight: 800 });
  text(ctx, `ಉಳಿದ ಪಾಯಿಂಟ್ಸ್: ${st.left}`, 880, 1295, 300, 30, { color: "#111", align: "center", weight: 800 });
  return toBlob(c);
}

// ---------------- auction highlights ----------------
export async function highlightsImageBlob(h) {
  const names = (arr, f) => arr.slice(0, 2).map(f).join(", ") + (arr.length > 2 ? ` +${arr.length - 2}` : "");
  const top = h.priciest.players[0];
  const sample = ["ಹರಾಜಿನ ಮುಖ್ಯಾಂಶಗಳು ಮಾಣಿ ಟ್ರೋಫಿ ಅತ್ಯಂತ ದುಬಾರಿ ಆಟಗಾರ ಅತಿ ಹೆಚ್ಚು ಖರ್ಚು ಮಾಡಿದ ತಂಡ ಹೆಚ್ಚು ಪಾಯಿಂಟ್ಸ್ ಉಳಿಸಿದ ಅತ್ಯಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಖರೀದಿ ಒಟ್ಟು ಮಾರಾಟ ಆಟಗಾರರು ಪಾಯಿಂಟ್ಸ್ ಸರಾಸರಿ ಮಾರಾಟವಾಗದವರು",
    names(h.priciest.players, (p) => p.full_name), names(h.spender.teams, (t) => t.team_name), names(h.saver.teams, (t) => t.team_name), names(h.cheapest.players, (p) => p.full_name)].join(" ");
  await ensureFonts(sample);
  const [topPhoto, spLogo, svLogo] = await Promise.all([loadImg(photoOf(top)), loadImg(h.spender.teams[0]?.logo_url), loadImg(h.saver.teams[0]?.logo_url)]);
  const W = 1080, H = 1350;
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const ctx = c.getContext("2d");
  background(ctx, W, H);
  text(ctx, "🏆 ಹರಾಜಿನ ಮುಖ್ಯಾಂಶಗಳು", W / 2, 140, 940, 76, { align: "center", weight: 900, color: "#FFD25A" });
  text(ctx, "ಮಾಣಿ ಟ್ರೋಫಿ 2027 · ದರ್ಖಾಸ್ತ್ ಕಾಲೋನಿ ಗೆಳೆಯರ ಬಳಗ", W / 2, 200, 940, 32, { align: "center", weight: 700 });

  const card = (col, row, label, big, small, img, fallback) => {
    const w = 480, hgt = 330, x = 60 + col * (w + 60), y = 260 + row * (hgt + 30);
    ctx.fillStyle = "rgba(255,255,255,.1)"; rr(ctx, x, y, w, hgt, 28); ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,210,90,.8)"; rr(ctx, x, y, w, hgt, 28); ctx.stroke();
    text(ctx, label, x + 28, y + 56, w - 56, 30, { color: "#FFD25A", weight: 800, min: 18 });
    photoBox(ctx, img, x + 28, y + 86, 130, 160, fallback);
    text(ctx, big, x + 180, y + 150, w - 205, 48, { weight: 900, min: 22 });
    text(ctx, small[0] || "", x + 180, y + 200, w - 205, 30, { weight: 700, color: "rgba(255,255,255,.9)", min: 16 });
    text(ctx, small[1] || "", x + 180, y + 240, w - 205, 28, { weight: 700, color: "#FFD25A", min: 16 });
    text(ctx, small[2] || "", x + 28, y + 296, w - 56, 26, { weight: 700, color: "rgba(255,255,255,.85)", min: 15 });
  };
  card(0, 0, "💎 ಅತ್ಯಂತ ದುಬಾರಿ ಆಟಗಾರ", names(h.priciest.players, (p) => p.full_name), [`${h.priciest.price} ಪಾಯಿಂಟ್ಸ್`, ""], topPhoto, "💎");
  card(1, 0, "💸 ಅತಿ ಹೆಚ್ಚು ಖರ್ಚು", names(h.spender.teams, (t) => t.team_name), [`${h.spender.spent} ಪಾಯಿಂಟ್ಸ್ ಖರ್ಚು`, ""], spLogo, "💸");
  card(0, 1, "💰 ಹೆಚ್ಚು ಪಾಯಿಂಟ್ಸ್ ಉಳಿಸಿದ ತಂಡ", names(h.saver.teams, (t) => t.team_name), [`${h.saver.left} ಪಾಯಿಂಟ್ಸ್ ಉಳಿದಿದೆ`, ""], svLogo, "💰");
  card(1, 1, "🎯 ಅತ್ಯಂತ ಕಡಿಮೆ ಬೆಲೆಯ ಖರೀದಿ", `${h.cheapest.price} ಪಾಯಿಂಟ್ಸ್`, [`${h.cheapest.players.length} ಆಟಗಾರರು`, ""], null, "🎯");
  // totals row
  const x = 60, y = 260 + 2 * 360, w = W - 120, hh = 300;
  ctx.fillStyle = GOLD; rr(ctx, x, y, w, hh, 28); ctx.fill();
  const cell = (cx, big, label) => { text(ctx, String(big), cx, y + 150, 300, 96, { align: "center", color: "#111", weight: 900 }); text(ctx, label, cx, y + 215, 300, 32, { align: "center", color: "#3b1a09", weight: 800 }); };
  cell(x + w / 6, h.totals.sold, "ಮಾರಾಟವಾದ ಆಟಗಾರರು");
  cell(x + w / 2, h.totals.spent, "ಒಟ್ಟು ಪಾಯಿಂಟ್ಸ್ ಖರ್ಚು");
  cell(x + (w * 5) / 6, h.totals.avg, "ಸರಾಸರಿ ಬೆಲೆ");
  void POINTS;
  return toBlob(c);
}

// ---------------- save / share ----------------
export async function shareOrSave(blob, filename, title) {
  const file = new File([blob], filename, { type: "image/png" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return "shared"; }
    catch (e) { if (e && e.name === "AbortError") return "cancelled"; }
  }
  return saveBlob(blob, filename);
}
export function saveBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return "saved";
}
export const canShareFiles = () => {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(["x"], "x.png", { type: "image/png" })] })); } catch { return false; }
};
