// Petits sons d'interface synthétisés en direct (Web Audio) : rien à télécharger.
let ctx = null, master = null;
const enabled = () => { try { return (JSON.parse(localStorage.getItem("tete-libre-local")) || {}).sound !== false; } catch { return true; } };

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    master = ctx.createGain();
    master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

// note « marimba » : sinus + harmonique, attaque rapide, chute exponentielle
function mallet(freq, at = 0, dur = 0.35, vol = 0.22) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + at;
  for (const [mult, g] of [[1, 1], [4, 0.18], [10, 0.04]]) {
    const o = c.createOscillator(), v = c.createGain();
    o.type = "sine"; o.frequency.value = freq * mult;
    v.gain.setValueAtTime(0.0001, t);
    v.gain.exponentialRampToValueAtTime(vol * g, t + 0.006);
    v.gain.exponentialRampToValueAtTime(0.0001, t + dur / mult ** 0.3);
    o.connect(v).connect(master); o.start(t); o.stop(t + dur + 0.05);
  }
}
function blip(freq, at = 0, dur = 0.08, type = "triangle", vol = 0.12, to = null) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + at;
  const o = c.createOscillator(), v = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
  v.gain.setValueAtTime(0.0001, t);
  v.gain.exponentialRampToValueAtTime(vol, t + 0.005);
  v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(v).connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function swish(at = 0, dur = 0.22, up = true, vol = 0.12) {
  const c = ac(); if (!c) return;
  const t = c.currentTime + at;
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = c.createBufferSource(); src.buffer = buf;
  const f = c.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 1.2;
  f.frequency.setValueAtTime(up ? 600 : 2400, t);
  f.frequency.exponentialRampToValueAtTime(up ? 3200 : 500, t + dur);
  const v = c.createGain(); v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(v).connect(master); src.start(t); src.stop(t + dur);
}
const buzz = () => { try { navigator.vibrate?.(12); } catch { /* pas de vibreur */ } };

const SOUNDS = {
  tap: () => blip(1250, 0, 0.045, "sine", 0.07),
  pop: () => { blip(520, 0, 0.09, "sine", 0.14, 980); },
  yes: () => { swish(0, 0.18, true, 0.06); mallet(784, 0.02); mallet(1175, 0.1); },
  no: () => { swish(0, 0.18, false, 0.06); mallet(523, 0.02, 0.3, 0.16); mallet(392, 0.1, 0.35, 0.14); },
  cash: () => { swish(0, 0.16, true, 0.05); mallet(1568, 0.02, 0.5, 0.18); mallet(2093, 0.09, 0.6, 0.16); blip(4200, 0.09, 0.05, "square", 0.02); },
  done: () => { [523, 659, 784, 1047, 1319].forEach((f, i) => mallet(f, i * 0.085, 0.6, 0.18)); },
  step: () => mallet(988, 0, 0.18, 0.1),
  back: () => mallet(659, 0, 0.18, 0.08),
  error: () => { blip(220, 0, 0.12, "triangle", 0.12); blip(180, 0.12, 0.16, "triangle", 0.12); },
  key: () => blip(1800, 0, 0.03, "sine", 0.05),
};
export function sfx(name) {
  if (!enabled()) return;
  try { SOUNDS[name]?.(); if (["yes", "cash", "done", "no"].includes(name)) buzz(); } catch { /* le son n'est pas essentiel */ }
}
