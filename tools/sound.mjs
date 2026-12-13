// node tools/sound.mjs <out.wav>   The soundtrack of the demo film, made from noise and sine waves. No samples, no music library.
// Times are seconds in the finished film (scenes start at 0, 20.5, 35, 55, 72.5, 82.5, 96 and 104).
import { writeFileSync } from 'node:fs';
const R = 48000, T = 119.5, N = Math.round(R * T), L = new Float32Array(N), Q = new Float32Array(N), TAU = Math.PI * 2; let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 1073741823.5 - 1, db = (v) => 10 ** (v / 20), env = (pts) => (t) => { if (t <= pts[0][0]) return db(pts[0][1]); for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) { const [a, x] = pts[i - 1], [b, y] = pts[i]; return db(x + (y - x) * (t - a) / (b - a)); } return db(pts[pts.length - 1][1]); };
const low = (f) => { let y = 0; const k = 1 - Math.exp(-TAU * f / R); return (x) => y += k * (x - y); }, high = (f) => { const l = low(f); return (x) => x - l(x); };
// A small room: four combs and two all-pass filters.
function room(buf, wet) { const C = [1557, 1617, 1491, 1422, 1277].map((n) => Math.round(n * 1.7)), out = new Float32Array(N); for (const n of C) { const d = new Float32Array(n); let i = 0, lp = 0; for (let k = 0; k < N; k++) { const v = d[i]; lp += 0.35 * (v - lp); d[i] = buf[k] + lp * 0.84; out[k] += v / C.length; i = (i + 1) % n; } } for (const n of [347, 113]) { const d = new Float32Array(n); let i = 0; for (let k = 0; k < N; k++) { const v = d[i], x = out[k] - 0.6 * v; d[i] = x; out[k] = v + 0.6 * x; i = (i + 1) % n; } } for (let k = 0; k < N; k++) out[k] = buf[k] * (1 - wet) + out[k] * wet; return out; }

{ // the water: deep rumble plus a hiss, from the left first, because that is where the valley is
  const vol = env([[0, -80], [4.6, -80], [6.5, -33], [11.9, -22], [15.5, -11], [17.2, -9], [18.2, -34], [20.4, -60], [22, -40], [26, -44], [28, -80], [35, -44], [38, -24], [42.3, -12], [43.0, -13], [43.5, -52], [49.1, -52], [49.9, -14], [53, -13], [55, -38], [57, -80], [69.5, -80], [72, -34], [72.5, -60], [82.5, -26], [84, -16], [88.6, -15], [90.2, -40], [96, -70]]), pan = env([[0, -14], [12, -10], [17, 0]]);
  const a = low(95), b = low(140), c = low(620), d = high(260), e = low(95), f = low(140), g = low(620), h = high(260), slow = low(1.1), roll = low(7);
  for (let k = 0; k < N; k++) { const t = k / R, x = rnd(), y = rnd(), w = 1 + 55 * slow(rnd()) + 9 * roll(rnd()), v = vol(t) * Math.max(0.35, Math.min(1.7, w)); if (v < 2e-4) continue; L[k] += v * (b(a(x)) * 9 + d(c(x)) * 0.8); Q[k] += v * pan(t) * (f(e(0.5 * x + 0.8 * y)) * 9 + h(g(y)) * 0.8); }
}
{ // a low held tone under the night
  const vol = env([[0, -60], [3, -31], [17.2, -27], [18.2, -33], [35, -33], [42.8, -25], [43.6, -29], [49, -24], [55, -33], [63, -36], [72.5, -33], [82.5, -30], [96, -38], [104, -60]]);
  for (let k = 0; k < N; k++) { const t = k / R, v = vol(t); const s = Math.sin(TAU * 55 * t) + 0.6 * Math.sin(TAU * 55.35 * t) + 0.35 * Math.sin(TAU * 82.5 * t) + 0.14 * Math.sin(TAU * 110.4 * t); L[k] += v * s; Q[k] += v * (s * 0.8 + 0.2 * Math.sin(TAU * 55.2 * t + 1)); }
}
const add = (at, len, fn, gl = 1, gr = 1, bus) => { const a = Math.round(at * R), n = Math.round(len * R); for (let i = 0; i < n && a + i < N; i++) { const s = fn(i / R); (bus ? bus[0] : L)[a + i] += s * gl; (bus ? bus[1] : Q)[a + i] += s * gr; } };
const wetL = new Float32Array(N), wetR = new Float32Array(N), wet = [wetL, wetR];
const tap = (at) => { add(at, 0.09, (t) => db(-13) * Math.sin(TAU * (900 - 4500 * t) * t) * Math.exp(-t * 60)); add(at, 0.3, (t) => db(-17) * Math.sin(TAU * 88 * t) * Math.exp(-t * 14)); };
const bell = (at, f, v, len = 2.6) => add(at, len, (t) => db(v) * (Math.sin(TAU * f * t) + 0.28 * Math.sin(TAU * f * 2.01 * t) * Math.exp(-t * 3)) * Math.min(1, t * 120) * Math.exp(-t * 2.1), 1, 0.85, wet);
tap(11.9); tap(90.1); tap(59.6);
for (let i = 0; i < 6; i++) bell(22.1 + i * 0.13, [329.63, 369.99, 440, 493.88, 554.37, 659.26][i], -27, 1.8); // the six ways out
for (const t of [43.5, 44.5, 45.5, 46.5, 47.5, 48.5]) add(t, 0.16, (x) => db(-20) * Math.sin(TAU * 1150 * x) * Math.exp(-x * 70) + db(-21) * Math.sin(TAU * 190 * x) * Math.exp(-x * 32), 1, 1, wet); // the clock has stopped, time has not
{ // the siren, wound up by hand
  let ph = 0; const lp = low(1500), hp = high(190), v = env([[0, -60], [0.5, -27], [2.2, -19.5], [5.2, -20], [7.6, -31], [8.8, -60]]); add(63.6, 8.8, (t) => { const f = t < 2.2 ? 150 + 285 * (1 - (1 - t / 2.2) ** 2) : t < 5.2 ? 435 + 7 * Math.sin((t - 2.2) * 2.1) : 435 - 255 * ((t - 5.2) / 3.6) ** 1.25; ph += f / R; const p = ph % 1, s = (p < 0.5 ? 1 : -1) * 0.55 + Math.sin(TAU * p) * 0.6 + 0.2 * Math.sin(TAU * p * 1.5); return v(t) * hp(lp(s)); }, 0.75, 1, wet);
}
add(76.9, 5.0, (() => { const l = low(900), h = high(350); return (t) => db(-25) * Math.sin(Math.PI * t / 5) ** 2 * h(l(rnd())) * 2.2; })(), 1, 1); // the dive into one valley
bell(90.4, 440, -25); bell(90.62, 659.26, -25); // an answer
add(96.05, 0.35, (() => { const h = high(1200), l = low(5200); return (t) => db(-21) * h(l(rnd())) * Math.exp(-t * 13) * (1 + 0.8 * Math.sin(t * 190)); })(), 0.8, 1); bell(96.3, 329.63, -29);
{ // the end: an open chord that rises by one step on the last line
  const v = env([[0, -60], [2.5, -32], [8, -29], [12.2, -24], [13.8, -24], [15.5, -60]]), chord = [110, 164.81, 220, 277.18, 329.63]; add(104, 15.5, (t) => { let s = 0; chord.forEach((f, i) => { s += Math.sin(TAU * f * t + i) * (1 + 0.25 * Math.sin(t * (0.5 + i * 0.13) + i)) / (1 + i * 0.35); }); return v(t) * s; }, 1, 0.94, wet); bell(115.9, 659.26, -22, 3.4); bell(116.15, 880, -25, 3.2);
}
const A = room(wetL, 0.42), B = room(wetR, 0.45); let peak = 0; for (let k = 0; k < N; k++) { const g = Math.min(1, k / (R * 0.4), (N - k) / (R * 0.8)); L[k] = Math.tanh((L[k] + A[k]) * g * 1.15); Q[k] = Math.tanh((Q[k] + B[k]) * g * 1.15); peak = Math.max(peak, Math.abs(L[k]), Math.abs(Q[k])); }
const out = Buffer.alloc(44 + N * 4), gain = 0.89 / peak; out.write('RIFF', 0); out.writeUInt32LE(36 + N * 4, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(2, 22); out.writeUInt32LE(R, 24); out.writeUInt32LE(R * 4, 28); out.writeUInt16LE(4, 32); out.writeUInt16LE(16, 34); out.write('data', 36); out.writeUInt32LE(N * 4, 40);
for (let k = 0; k < N; k++) { out.writeInt16LE(Math.round(L[k] * gain * 32767), 44 + k * 4); out.writeInt16LE(Math.round(Q[k] * gain * 32767), 46 + k * 4); } writeFileSync(process.argv[2], out); console.log('peak before gain', peak.toFixed(2));
