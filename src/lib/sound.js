// "Sold!" sound made with the browser's audio engine (no audio file to download).
// Browsers only allow sound after the visitor has tapped something, so the page has a sound on/off button.
let ctx = null;

export function unlockAudio() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === "suspended") ctx.resume();
  } catch { ctx = null; }
  return !!ctx;
}

function tone(freq, at, dur, type = "triangle", vol = 0.2) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(ctx.destination);
  o.start(at); o.stop(at + dur + 0.05);
}

// one wooden gavel knock: a quick low thump plus a short click
function knock(at) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(210, at);
  o.frequency.exponentialRampToValueAtTime(55, at + 0.12);
  g.gain.setValueAtTime(0.9, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
  o.connect(g).connect(ctx.destination);
  o.start(at); o.stop(at + 0.22);

  const len = Math.floor(ctx.sampleRate * 0.04);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const n = ctx.createBufferSource(), ng = ctx.createGain(), f = ctx.createBiquadFilter();
  f.type = "bandpass"; f.frequency.value = 1800;
  ng.gain.value = 0.7;
  n.buffer = buf; n.connect(f).connect(ng).connect(ctx.destination);
  n.start(at);
}

export function playSold() {
  if (!unlockAudio() || !ctx) return;
  const t = ctx.currentTime + 0.02;
  knock(t); knock(t + 0.24);
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, t + 0.55 + i * 0.12, 0.4, "triangle", 0.22));
  [523.25, 659.25, 783.99].forEach((f) => tone(f, t + 1.05, 1.0, "sine", 0.13));
}
