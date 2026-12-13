import { View } from './view.js';
import { unpack } from './pack.js';
import { dequant } from './run.js';
import { lastCall, route, tobler } from './escape.js';
import { project, unproject } from './terrain.js';
import { World } from './world.js';
import { renderCard, LANGS } from './card.js';

const $ = (id) => document.getElementById(id), INF = Infinity, film = new URLSearchParams(location.search).has('film');
const view = new View($('c')), world = new World($('world'));
// pace: share of a fit adult's walking speed. react: seconds to wake up, dress and get out of the door.
const S = { time: 0, t: 0, rate: 0, stop: 0, pace: 0.6, react: 180, siren: null, scene: null, derna: null, run: 0, tweens: [], waits: [], labels: [], dots: [], walkers: false, mode: 'story', onTap: null };
window.__app = { S, view, world };
document.body.classList.toggle('film', film);

// ---------- small tools
const ease = (k) => k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2;
const tween = (obj, to, secs) => new Promise((done) => { const from = {}; for (const k in to) from[k] = obj[k] ?? 0; S.tweens = S.tweens.filter((w) => !(w.obj === obj && Object.keys(to).some((k) => k in w.to))); S.tweens.push({ obj, from, to, secs: Math.max(secs, 1e-3), at: 0, done }); });
const wait = (secs) => new Promise((done) => S.waits.push({ at: S.time + secs, done }));
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const mins = (s) => Math.max(0, Math.round(s / 60)), nf = (n) => n.toLocaleString('en-US');
const metres = (gx, gy) => [(gx - S.scene.nx / 2) * S.scene.dx, (gy - S.scene.ny / 2) * S.scene.dx];
const COMPASS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'], compass = (deg) => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
const below = (arr, v) => { let a = 0, b = arr.length; while (a < b) { const m = (a + b) >> 1; if (arr[m] < v) a = m + 1; else b = m; } return a; }; // how many are < v
// Some hosts unzip .gz files on the way, some don't, so look at the first two bytes.
const gunzip = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); const b = await r.arrayBuffer(), u = new Uint8Array(b, 0, 2); return u[0] === 0x1f && u[1] === 0x8b ? new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b; };

// ---------- a simulation result becomes a scene
function open(o) {
  const N = o.nx * o.ny, z = new Float32Array(N), arrival = new Float32Array(N);
  for (let i = 0; i < N; i++) { z[i] = o.z[i] / 4; arrival[i] = o.arrival[i] === 65535 ? INF : o.arrival[i]; }
  const s = S.scene = { ...o, z, arrival, places: o.places || [], homes: o.homes || new Uint16Array(0) };
  const e = lastCall({ nx: s.nx, ny: s.ny, dx: s.dx, z, arrival, sea: s.sea, pace: S.pace }); s.last = e.last; s.next = e.next;
  view.setScene(s); setHomes(s.homes); S.t = 0; S.rate = 0; S.siren = null; S.labels = []; S.dots = []; S.walkers = false; S.end = Math.max(60, lastNews(s) + 240); S.stop = S.end; document.body.classList.remove('siren'); return s;
}
const lastNews = (s) => { let m = 0; for (const a of s.arrival) if (a < INF && a > m) m = a; return Math.min(m, s.times[s.times.length - 1]); };

function setHomes(h) { // Uint16 pairs, 1/64 cell
  const s = S.scene, n = h.length / 2, A = new Float32Array(n * 5), risk = []; s.homes = h; let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) {
    const x = h[i * 2] / 64, y = h[i * 2 + 1] / 64, c = (y | 0) * s.nx + (x | 0), a = s.arrival[c], l = s.last[c];
    A[i * 5] = x; A[i * 5 + 1] = y; A[i * 5 + 2] = a === INF ? 1e9 : a; A[i * 5 + 3] = l === INF ? 1e9 : l === -INF ? -1e9 : l; A[i * 5 + 4] = rnd();
    if (a < INF) risk.push({ i, x, y, c, a, l, r: A[i * 5 + 4] });
  }
  s.risk = risk; s.sortA = Float32Array.from(risk, (r) => r.a).sort(); s.sortL = Float32Array.from(risk, (r) => r.l).sort(); s.paths = null; view.setLights(A); drawCurve();
}
const counts = (t) => { const s = S.scene, wet = below(s.sortA, t + 0.01), ok = s.risk.length - below(s.sortL, t + S.react); return { wet, ok: Math.min(ok, s.risk.length - wet), late: Math.max(0, s.risk.length - wet - ok), all: s.risk.length }; };
const outIfSiren = (t) => S.scene.risk.length - below(S.scene.sortL, t + S.react);

// ---------- people walking out after the siren
function buildPaths() {
  const s = S.scene; if (s.paths) return; const step = Math.max(1, Math.ceil(s.risk.length / 6000)); s.paths = [];
  for (let k = 0; k < s.risk.length; k += step) { const h = s.risk[k]; if (h.l === -INF) continue; const r = route({ nx: s.nx, dx: s.dx, z: s.z, next: s.next }, h.c, S.pace), P = [[h.x, h.y, 0]]; let t = 0;
    for (let j = 1; j < r.cells.length; j++) { const a = r.cells[j - 1], b = r.cells[j], bx = b % s.nx, by = (b / s.nx) | 0, run = s.dx * Math.hypot(bx - a % s.nx, by - ((a / s.nx) | 0)); t += run / (tobler((s.z[b] - s.z[a]) / run) * S.pace); P.push([bx + 0.2 + 0.6 * h.r, by + 0.2 + 0.6 * ((h.r * 7.7) % 1), t]); }
    s.paths.push({ h, P, T: t }); }
}
function walkerDots(out) {
  if (!S.walkers || S.siren === null) return; buildPaths(); const go = S.siren + S.react;
  for (const { h, P, T } of S.scene.paths) { if (h.l < go) continue; const t = S.t - S.siren - S.react * (0.35 + 0.65 * h.r); if (t <= 0) continue; let k = 1; while (k < P.length - 1 && P[k][2] < t) k++; const a = P[k - 1], b = P[k], f = Math.min(1, Math.max(0, (t - a[2]) / Math.max(1e-6, b[2] - a[2]))), safe = t >= T; out.push(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, safe ? 30 : 34, 3, ...(safe ? [0.30, 0.78, 0.42, 0.9] : [0.86, 1, 0.88, 1])); }
}

// ---------- the curve: for every minute, who is under water, who is too late, who can still leave
function drawCurve() {
  const c = $('curve'), s = S.scene; if (!s || $('bar').hidden) return; const d = Math.min(2, devicePixelRatio || 1), W = c.clientWidth, H = c.clientHeight, g = c.getContext('2d'); if (!W) return; c.width = W * d; c.height = H * d; g.scale(d, d); g.clearRect(0, 0, W, H); const base = H - 16, all = Math.max(1, s.risk.length), h = base - 2;
  if (s.risk.length) for (let x = 0; x < W; x += 2) { const n = counts(x / W * S.end), y1 = base - n.wet / all * h, y2 = y1 - n.late / all * h; g.fillStyle = '#2d5f86'; g.fillRect(x, y1, 1.4, base - y1); g.fillStyle = '#ff3a26'; g.fillRect(x, y2, 1.4, y1 - y2); g.fillStyle = '#ffb45e66'; g.fillRect(x, base - h, 1.4, y2 - (base - h)); }
  g.fillStyle = '#ffffff30'; g.fillRect(0, base, W, 1); g.fillStyle = '#8b8d91'; g.font = '600 12px Overpass, sans-serif'; const step = [5, 10, 15, 30, 60, 120, 240].find((m) => S.end / 60 / m <= 11) || 480;
  for (let m = 0; m * 60 <= S.end; m += step) { const x = m * 60 / S.end * W; g.textAlign = m === 0 ? 'left' : x > W - 24 ? 'right' : 'center'; g.fillText(m === 0 ? 'dam breaks' : m + ' min', x, H - 2); }
}
function showBar(on) { $('bar').hidden = !on; if (on) drawCurve(); }
function setSiren(t) { S.siren = t === null ? null : Math.max(0, Math.min(S.end, t)); document.body.classList.toggle('siren', t !== null); S.walkers = t !== null; }

// ---------- words
let pressed = null;
function say(line, sub = '', buttons = []) {
  const el = $('say'); el.classList.toggle('on', !!line); if (!line) { $('acts').replaceChildren(); return Promise.resolve(-1); }
  $('line').innerHTML = line; $('sub').innerHTML = sub; const p = new Promise((r) => { pressed = r; });
  $('acts').replaceChildren(...buttons.map((b, i) => { const e = document.createElement('button'); e.textContent = b; e.onclick = () => pressed(i); return e; })); return p;
}
const label = (text, x, y, cls = '', up = 0) => ({ text, x, y, cls, up });
function labels() { const box = $('labels'); while (box.children.length < S.labels.length) box.append(document.createElement('div')); while (box.children.length > S.labels.length) box.lastChild.remove(); const put = []; S.labels.forEach((l, i) => { const e = box.children[i], [x, y, w] = view.toScreen(l.x, l.y, l.up), wide = l.text.length * 8 + 14, free = l.cls || !put.some((q) => Math.abs(q[1] - y) < 17 && x < q[0] + q[2] && q[0] < x + wide); if (free) put.push([x, y, wide]); if (e.textContent !== l.text) e.textContent = l.text; if (e.className !== l.cls) e.className = l.cls; const off = !free || w <= 0 || x < -60 || y < -20 || x > innerWidth + 60 || y > innerHeight + 20; e.style.display = off ? 'none' : ''; e.style.transform = `translate(${x.toFixed(1)}px, ${(y - 10).toFixed(1)}px)`; }); }

const fly = (gx, gy, dist, pitch, yaw = view.cam.yaw, secs = 2.6) => { const [x, y] = metres(gx, gy), i = (gy | 0) * S.scene.nx + (gx | 0); return tween(view.cam, { x, y, dist, pitch, yaw, h: Math.max(0, S.scene.z[i] || 0) }, secs); };
const lookTo = (to, secs = 2) => tween(view.look, to, secs);
const play = (rate, stop = S.end) => { S.rate = rate; S.stop = stop; };

// ---------- walking in a straight line: what a person in the dark would do
function straight(x, y, angle, t0, reach = INF) {
  const s = S.scene, P = [[x, y, t0]]; let t = t0, c = (y | 0) * s.nx + (x | 0), d = 0; const st = 0.25;
  for (let k = 0; k < 900; k++) {
    const X = x + Math.sin(angle) * st, Y = y - Math.cos(angle) * st; if (X < 1 || Y < 1 || X >= s.nx - 1 || Y >= s.ny - 1) break; const j = (Y | 0) * s.nx + (X | 0);
    if (d >= reach || s.z[j] <= 0) { const a = s.arrival[c]; return { P, end: a < INF ? 'water' : 'dry', t: a < INF ? Math.max(a, t) : t, c, shore: s.z[j] <= 0 }; }
    t += st * s.dx / (tobler(Math.max(-1, Math.min(1, (s.z[j] - s.z[c]) / s.dx))) * S.pace); if (s.arrival[j] <= t) return { P, end: 'water', t: s.arrival[j], c: j };
    d += st * s.dx; x = X; y = Y; c = j; P.push([x, y, t]); if (s.last[j] === INF) return { P, end: 'dry', t, c };
  }
  return { P, end: 'dry', t, c };
}
const trail = (P, t, rgb, size = 10, every = 2) => { const o = []; for (let k = 0; k < P.length && P[k][2] <= t; k += every) o.push(P[k][0], P[k][1], size, 2, ...rgb, 1); return o; };
const depthAt = (c, t) => { const s = S.scene, b = ((((c / s.nx) | 0) >> 4) * Math.ceil(s.nx / 16)) + ((c % s.nx) >> 4), k = Math.min(s.times.length - 1, below(s.times, t)), o = ((((c / s.nx) | 0) & 15) << 4) + ((c % s.nx) & 15); for (let i = view.offs[k]; i < view.offs[k + 1]; i++) if (s.ids[i] === b) return dequant(s.depth[i * 256 + o]); return 0; };

// ---------- Derna
const HOME = 5883; // a building beside the Sahaba mosque
async function story() {
  const me = ++S.run, live = () => me === S.run, s = open(S.derna); S.mode = 'story'; screen('map'); $('hud').hidden = true; showBar(false);
  const hx = s.homes[HOME * 2] / 64, hy = s.homes[HOME * 2 + 1] / 64, hc = (hy | 0) * s.nx + (hx | 0), wake = s.last[hc] - 40, [cx, cy] = cellOf(32.7595, 22.6395), aside = innerWidth > 900 ? 10 : 0;
  Object.assign(view.look, { lift: 0, ground: 0, safe: 0, shadow: 0, on: 0, dim: 0, react: S.react, size: 26, fade: 20 }); Object.assign(view.cam, { yaw: 0, pitch: 1.57, h: 0 }); fly(cx, cy, 7200, 1.57, 0, 0.001);
  say(''); lookTo({ on: 1 }, 4.5); fly(cx, cy, 6100, 1.57, 0, 6); await wait(1.4); if (!live()) return;
  await say('Derna, Libya. September 2023.', `Every light is a real building. There are ${nf(s.homes.length / 2)} of them.`, ['Go on']); if (!live()) return;

  for (;;) { // choose a direction
    S.t = wake; S.dots = []; S.rate = 0; S.walkers = false; view.look.shadow = 0; view.look.safe = 0; lookTo({ ground: 0, lift: 0 }, 1.2); fly(hx - aside, hy + 1, 2100, 1.57, 0, 2.4);
    S.labels = [label('you are here', hx, hy, 'you'), label('((( the sound', hx - 11, hy + 10.5, 'sound')];
    say('This one is your home.', 'It is the middle of the night. Something is roaring down the valley from the south-west, and it is getting louder. You can run one way. <b>Tap the place you would run to.</b>');
    document.body.classList.add('choose'); const tap = await new Promise((r) => { S.onTap = r; }); S.onTap = null; document.body.classList.remove('choose'); if (!live() || !tap) return;
    const ang = Math.atan2(tap[0] - hx, hy - tap[1]), w = straight(hx, hy, ang, wake, Math.max(60, Math.hypot(tap[0] - hx, tap[1] - hy) * s.dx)); await runStraight(w, wake, live); if (!live()) return;
    const got = w.end === 'dry', took = Math.max(0, w.t - wake), deep = deepest(w.c);
    const again = await say(got ? 'You got out.' : w.shore ? 'You reached the sea. <i>The water came after you.</i>' : 'The water caught up with you.', got ? 'You found one of the few directions that work. Here are all of them.' : `You were out for ${mmss(took)} minutes. It rose to ${deep.toFixed(1)} m where you stood.`, ['Show every direction', 'Try again']); if (!live()) return; if (again === 0) break;
  }
  const rays = compassRays(hx, hy, wake), good = rays.filter((r) => r.end === 'dry'); S.rays = rays;
  S.t = wake; S.dots = []; say('', ''); const st = { k: 0 }; S.drawRays = () => rays.flatMap((r) => trail(r.P, wake + (r.P[r.P.length - 1][2] - wake) * st.k, r.end === 'dry' ? [0.42, 0.95, 0.52] : [1, 0.20, 0.13], r.end === 'dry' ? 13 : 9, 2)); fly(hx - 4, hy + 2, 1180, 1.57, 0, 2.4); await tween(st, { k: 1 }, 3.4); if (!live()) return;
  await say(`${good.length} of 36 directions get out.`, `They lead ${compass(good.reduce((a, r) => a + r.deg, 0) / good.length)}, uphill, almost <b>towards</b> the sound. The other ${36 - good.length} end in the water.`, ['Show me the ground']); if (!live()) return;

  S.labels = [label('you were here', hx, hy, 'you')]; const r = route({ nx: s.nx, dx: s.dx, z: s.z, next: s.next }, hc, S.pace); S.t = 0; lookTo({ ground: 1, lift: 2.2, safe: 1 }, 3.2); fly(hx, hy, 1750, 0.66, 0.25, 3.6);
  await say('Which way is up?', `The green lines are ground the water never reached. It was <b>${Math.round(r.length)} metres</b> away. On a dark street, nothing tells you that.`, ['See the whole city']); if (!live()) return;

  S.drawRays = null; await cityRun(live, cx, cy); if (!live()) return; await sirenScene(live, cx, cy); if (!live()) return;
  const go = await say('The news moved on. <b>The other dams are still there.</b>', 'By 2050 most people on Earth will live downstream of a large dam built in the last century (UN University, 2021). Nobody should have to guess which way to walk.', ['Find a dam near someone you know', 'Stay in Derna']); if (!live()) return; say(''); if (go === 0) toWorld(); else explore();
}
const deepest = (c) => { const s = S.scene; let d = 0; for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) d = Math.max(d, dequant(s.hmax[c + j * s.nx + k] || 0)); return d; };
const compassRays = (x, y, t0) => Array.from({ length: 36 }, (_, i) => ({ deg: i * 10, ...straight(x, y, i * Math.PI / 18, t0) }));
async function runStraight(w, t0, live) { S.walk = w; say(''); play(26, Math.max(w.t + 25, t0 + 40)); while (live() && S.t < w.t + (w.end === 'dry' ? 2 : 14)) await wait(0.05); S.rate = 0; S.dots = trail(w.P, INF, [1, 1, 1], 9, 2); S.walk = null; }
async function cityRun(live, cx, cy) {
  S.labels = []; S.t = 1500; $('hud').hidden = false; showBar(true); lookTo({ shadow: 1, safe: 0.45, dim: 1 }, 1.5); fly(cx + 4, cy + 6, 5200, 0.82, 0.32, 3.5);
  say('The blue is the water. The <em>red</em> is its shadow.', 'Red homes are still dry, but it is already too late to walk out of them. Nobody can see that line. It runs through the city ahead of the flood.', []);
  const worst = worstSecond(); await wait(2.5); play(62, worst); while (live() && S.t < worst - 0.5) await wait(0.05); if (!live() || S.t > worst + 5) return; const n = counts(S.t);
  await say(`${nf(n.wet)} homes are under water. <em>${nf(n.late)} more are already too late.</em>`, 'Their streets are dry and their lights are on. But from this minute, nobody in the red can get out on foot any more, even if the phone rings right now.', ['Let it run']); if (!live()) return; say(''); const stop = Math.min(S.end, worst + 1150); play(105, stop); while (live() && S.t < stop - 1) await wait(0.1);
}
// The moment with the most homes that are dry but lost, counted against every home that is already wet.
function worstSecond() { let best = 0, at = S.end; for (let t = 0; t < S.end; t += 5) { const n = counts(t), v = n.late - 4 * n.wet; if (v > best) { best = v; at = t; } } return at; }
async function sirenScene(live, cx, cy) {
  const s = S.scene, first = s.sortA[0], walks = s.risk.filter((h) => h.l > -INF).map((h) => route({ nx: s.nx, dx: s.dx, z: s.z, next: s.next }, h.c, S.pace).length).sort((a, b) => a - b), half = walks[walks.length >> 1];
  S.walkers = true; setSiren(600); S.t = 600; play(75, S.end); fly(cx + 2, cy + 3, 4300, 0.70, -0.25, 3);
  await say(`${mins(first)} minutes. ${Math.round(half / 10) * 10} metres.`, `In this simulation the first home floods after ${mins(first)} minutes, and half the homes are within ${Math.round(half / 10) * 10} m of dry ground. There was no automatic alarm. <b>Drag the siren.</b> When would you have pressed it?`, ['Go on']); setSiren(null); S.rate = 0;
}
const cellOf = (lat, lon) => { const s = S.scene, [x, y] = project(lat, lon, s.zoom); return [x - s.wx, y - s.wy]; };

// ---------- free look: stand anywhere
function explore() {
  S.run++; S.mode = 'explore'; say(''); S.drawRays = null; S.dots = []; const s = S.scene; screen('map'); $('hud').hidden = false; showBar(true); placeLabels();
  let x0 = s.nx, x1 = 0, y0 = s.ny, y1 = 0; const src = s.risk.length > 60 ? s.risk.map((h) => [h.x, h.y]) : Array.from(s.arrival.keys()).filter((i) => s.arrival[i] < INF).map((i) => [i % s.nx, (i / s.nx) | 0]); for (const [x, y] of src) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const span = Math.max((x1 - x0) / Math.max(0.6, innerWidth / innerHeight), y1 - y0) * s.dx; lookTo({ on: 1, ground: 1, lift: span > 30000 ? 3 : 2.2, safe: 0.5, shadow: 1, dim: 1, react: S.react }, 1.5); view.look.size = span > 9000 ? 40 : 26; view.look.fade = span > 9000 ? 60 : 20; fly((x0 + x1) / 2, (y0 + y1) / 2 + 2, Math.max(1500, span * 1.75), 0.95, 0, 2.2);
  if (S.t >= S.end - 1) S.t = 0; play(S.end / 45);
}
function placeLabels() { const s = S.scene; S.labels = [label(s.name, s.dam[0], s.dam[1], 'dam')]; for (const p of s.places) { if (S.labels.length > 22) break; const a = near(s.arrival, p.x, p.y); if (p.k === 'place_of_worship' ? p.n !== 'مسجد الصحابة' : !p.en && s.name === S.derna.name) continue; if (s.name !== S.derna.name && a === INF && p.k !== 'city' && p.k !== 'town') continue; S.labels.push(label((p.n === 'مسجد الصحابة' ? 'Al-Sahaba mosque' : p.en || p.n) + (a < INF ? `  ${mins(a)} min` : ''), p.x, p.y)); } }
const near = (arr, x, y, R = 1) => { const s = S.scene; let a = INF; for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) { const X = (x | 0) + k, Y = (y | 0) + j; if (X >= 0 && Y >= 0 && X < s.nx && Y < s.ny) a = Math.min(a, arr[Y * s.nx + X]); } return a; };

function stand(x, y) {
  const s = S.scene, c = (y | 0) * s.nx + (x | 0), a = s.arrival[c], l = s.last[c], box = $('here'), [lat, lon] = unproject(s.wx + x, s.wy + y, s.zoom); box.hidden = false; S.labels = S.labels.filter((q) => q.cls !== 'you' && q.cls !== 'good'); S.labels.unshift(label('you', x, y, 'you')); S.card = null; S.dots = []; box.classList.remove('no'); $('hereArrow').style.display = '';
  if (s.sea[c] && s.z[c] <= 0) { $('hereHead').textContent = 'This is open water.'; $('hereBody').textContent = 'Pick a spot on land.'; $('print').hidden = true; $('hereArrow').style.display = 'none'; return; }
  if (a === INF) { $('hereHead').textContent = 'The water doesn\'t reach this spot.'; $('hereBody').textContent = l === INF ? 'In this simulation it stays dry. If people run towards you, let them in.' : 'It is right at the edge of the flood. Go a little higher.'; $('print').hidden = true; $('hereArrow').style.display = 'none'; return; }
  if (l === -INF || l - S.react < 0) { box.classList.add('no'); $('hereHead').textContent = 'There is no way out on foot from here.'; $('hereBody').textContent = `The water arrives after about ${mins(a)} min and can be ${deepest(c).toFixed(0)} m deep. Even leaving at the first second is too late. This spot needs a siren upstream, a strong tall building, or nobody living here.`; $('print').hidden = true; return; }
  const r = route({ nx: s.nx, dx: s.dx, z: s.z, next: s.next }, c, S.pace), ex = r.end % s.nx + 0.5, ey = ((r.end / s.nx) | 0) + 0.5, deg = (Math.atan2(ex - x, y - ey) * 180 / Math.PI + 360) % 360, leave = Math.floor(l / 60), m = Math.max(10, Math.round(r.length / 10) * 10);
  $('hereHead').textContent = `Go ${compass(deg)}. ${m} metres.`; $('hereBody').textContent = `Be out of the door within ${leave} min of the dam breaking. The water gets here after about ${mins(a)} min and can be ${deepest(c).toFixed(1)} m deep.`; $('print').hidden = false; S.bearing = deg; S.labels.push(label('dry ground', ex, ey, 'good'));
  S.dots = r.cells.flatMap((q, k) => k === 0 ? [] : [0, 0.5].flatMap((f) => { const p = r.cells[k - 1]; return [(p % s.nx) + 0.5 + ((q % s.nx) - (p % s.nx)) * f, ((p / s.nx) | 0) + 0.5 + (((q / s.nx) | 0) - ((p / s.nx) | 0)) * f, 11, 3, 0.5, 1, 0.6, 1]; }));
  const town = s.places.filter((p) => p.k !== 'place_of_worship').map((p) => [Math.hypot(p.x - x, p.y - y), p]).sort((p, q) => p[0] - q[0])[0];
  S.card = { bearing: deg, m, l: leave, a: mins(a), d: Math.max(1, Math.ceil(deepest(c))), w: Math.max(1, Math.ceil(r.time / 60)), c: Math.max(0, Math.round(r.climb)), place: s.name + (town ? ' · ' + (town[1].n || town[1].en) : ''), lat, lon, map: miniMap(x, y, r) };
}
function miniMap(x, y, r) { const s = S.scene, R = Math.max(9, Math.ceil(r.length / s.dx * 1.25)), px = 12, n = (2 * R + 1) * px, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), ox = (x | 0) - R, oy = (y | 0) - R; g.fillStyle = '#fff'; g.fillRect(0, 0, n, n); g.lineWidth = 1.6; g.strokeStyle = '#777';
  for (let j = 0; j <= 2 * R; j++) for (let i = 0; i <= 2 * R; i++) { const X = ox + i, Y = oy + j; if (X < 0 || Y < 0 || X >= s.nx || Y >= s.ny) continue; const q = Y * s.nx + X; if (s.sea[q]) { g.fillStyle = '#999'; g.fillRect(i * px, j * px, px, px); } else if (s.arrival[q] < INF) { g.beginPath(); g.moveTo(i * px, (j + 1) * px); g.lineTo((i + 1) * px, j * px); g.stroke(); } }
  g.fillStyle = '#000'; for (let i = 0; i < s.homes.length; i += 2) { const X = (s.homes[i] / 64 - ox) * px, Y = (s.homes[i + 1] / 64 - oy) * px; if (X > 0 && Y > 0 && X < n && Y < n) g.fillRect(X - 2, Y - 2, 4, 4); }
  g.lineWidth = px * 0.75; g.strokeStyle = '#000'; g.lineJoin = g.lineCap = 'round'; g.beginPath(); r.cells.forEach((q, k) => g[k ? 'lineTo' : 'moveTo']((q % s.nx - ox + 0.5) * px, (((q / s.nx) | 0) - oy + 0.5) * px)); g.stroke(); g.beginPath(); g.arc((x - ox) * px, (y - oy) * px, px * 1.3, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = px * 0.5; g.stroke(); return c.toDataURL('image/png'); }

// ---------- any dam on Earth
function screen(name) { const w = name === 'world'; $('world').hidden = !w; $('pick').hidden = !w; $('c').style.visibility = w ? 'hidden' : ''; $('labels').style.display = w ? 'none' : ''; $('goWorld').classList.toggle('on', w); $('goDerna').classList.toggle('on', !w && S.scene === S.dernaScene); if (w) { $('hud').hidden = true; showBar(false); $('here').hidden = true; say(''); world.resize(); } }
let dams = null;
async function toWorld() { S.run++; S.rate = 0; S.mode = 'world'; pressed = null; S.onTap = null; document.body.classList.remove('choose'); screen('world'); if (!dams) { $('pickCount').textContent = 'Loading…'; dams = JSON.parse(new TextDecoder().decode(await gunzip('data/dams.json.gz'))); world.set(dams.dams); } const old = dams.dams.filter((d) => d[7] && d[7] <= 1976).length, dated = dams.dams.filter((d) => d[7]).length; $('pickCount').textContent = `${nf(dams.dams.length)} of them. Of those with a known year, ${Math.round(100 * old / dated)} % are over 50 years old.`; world.draw(); }
const title = (d) => d[0] || (d[1] ? `Dam on the ${d[1]}` : 'Unnamed dam');
function choose(i) { const d = dams.dams[i]; world.sel = i; world.draw(); $('form').hidden = false; $('hits').replaceChildren(); $('fName').textContent = title(d); $('fWhere').textContent = [d[1] && d[0] ? d[1] : '', d[2], d[7] ? 'built ' + d[7] : ''].filter(Boolean).join(' · ');
  const [ha, hb] = dams.fit.hFromV, [va, vb] = dams.fit.vFromH, H = d[5] || Math.max(5, Math.round(ha * (d[6] || 1) ** hb)), V = d[6] || +(va * H ** vb).toPrecision(2); $('fH').value = H; $('fV').value = V; const g = [!d[5] && 'height', !d[6] && 'volume'].filter(Boolean).join(' and ');
  $('fNote').textContent = g ? `The ${g} is not in the open record. The number shown is a guess from other dams. Correct it if you can.` : 'Height and volume from Global Dam Watch.'; }
let worker = null;
function breakDam(d, H, V) {
  const me = ++S.run; $('busy').hidden = false; $('busyBar').value = 0; $('busyLine').textContent = 'Reading the ground around the dam'; $('busySub').textContent = 'Open elevation data, 16 tiles'; worker?.terminate(); worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }); const t0 = performance.now();
  return new Promise((resolve) => { worker.onerror = (e) => fail(e.message || 'the worker could not start'); const fail = (m) => { $('busy').hidden = true; $('fNote').textContent = 'That didn\'t work: ' + m; resolve(false); };
    worker.onmessage = ({ data: m }) => { if (me !== S.run) return;
      if (m.stage === 'ground') $('busyBar').value = m.p * 0.15; if (m.stage === 'valley') { $('busyLine').textContent = 'Finding the river through the dam'; $('busyBar').value = 0.18; }
      if (m.stage === 'water') { $('busyLine').textContent = `${mmss(m.t)} after the break`; $('busySub').textContent = `${m.km2.toFixed(1)} km² under water so far. ${Math.round(m.updates / 1e6)} million cell updates, on this computer.`; $('busyBar').value = 0.2 + 0.8 * m.p; }
      if (m.stage === 'error') fail(m.message);
      if (m.stage === 'done') { $('busy').hidden = true; worker.terminate(); const o = m.o; o.name = title(d); o.homes = new Uint16Array(0); o.places = []; open(o); S.liveMs = performance.now() - t0; explore(); S.big = V > 700 || H > 90 ? ' This dam is bigger than the failures the breach formula was built on, so treat the numbers as rough.' : ''; if (o.capped) note(`Stopped after ${mins(o.until)} simulated minutes to keep your computer responsive.`); people(S.run); resolve(true); } };
    worker.postMessage({ lat: d[3], lon: d[4], V: V * 1e6, H }); });
}
const note = (t) => { $('credit').textContent = t + (S.big || '') + ' Ground: Terrain Tiles on AWS. Dams: Global Dam Watch (CC BY 4.0). Buildings © OpenStreetMap contributors. This is a simulation.'; };
async function people(me) { // towns and buildings around the flood, from OpenStreetMap
  const s = S.scene; let x0 = s.nx, x1 = 0, y0 = s.ny, y1 = 0; for (let i = 0; i < s.arrival.length; i++) if (s.arrival[i] < INF) { const x = i % s.nx, y = (i / s.nx) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } if (x1 < x0) return note('The water did not leave the dam.');
  const p = 14, [n, w] = unproject(s.wx + x0 - p, s.wy + y0 - p, s.zoom), [so, e] = unproject(s.wx + x1 + p, s.wy + y1 + p, s.zoom), bb = `(${so.toFixed(4)},${w.toFixed(4)},${n.toFixed(4)},${e.toFixed(4)})`, km2 = (x1 - x0) * (y1 - y0) * s.dx * s.dx / 1e6; note('Asking OpenStreetMap who lives here…');
  const one = async (u, q) => { const r = await fetch(u, { method: 'POST', body: new URLSearchParams({ data: q }), signal: AbortSignal.timeout(40000) }); if (!r.ok) throw 0; const j = await r.json(); if (!j.elements?.length && j.remark) throw 0; return j.elements; };
  const ask = async (q) => { try { return await Promise.any(['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'].map((u) => one(u, q))); } catch { try { return await one('https://maps.mail.ru/osm/tools/overpass/api/interpreter', q); } catch { return null; } } };
  const at = (q) => { const [x, y] = project(q.lat ?? q.center.lat, q.lon ?? q.center.lon, s.zoom); return [x - s.wx, y - s.wy]; }, ok = ([x, y]) => x >= 0 && y >= 0 && x < s.nx && y < s.ny, rank = ['city', 'town', 'suburb', 'village', 'neighbourhood', 'hamlet'];
  const pl = await ask(`[out:json][timeout:25];node["place"~"^(${rank.join('|')})$"]["name"]${bb};out 400;`); if (me !== S.run) return; if (pl) { s.places = pl.map((q) => { const [x, y] = at(q); return { n: q.tags.name, en: q.tags['name:en'] || '', k: q.tags.place, x, y }; }).filter((q) => ok([q.x, q.y])).sort((a, b) => rank.indexOf(a.k) - rank.indexOf(b.k)); placeLabels(); }
  if (km2 > 2500) return note('This flood is too wide to load every building, so only towns are shown.');
  const b = await ask(`[out:json][timeout:28];way["building"]${bb};out center qt 30000;`); if (me !== S.run) return; if (!b) return note('OpenStreetMap is busy right now, so homes are missing. The water and the routes are still right.');
  const h = b.filter((q) => q.center).map(at).filter(ok); setHomes(Uint16Array.from(h.flatMap(([x, y]) => [Math.min(65535, Math.round(x * 64)), Math.min(65535, Math.round(y * 64))]))); tween(view.look, { on: 1 }, 0.1); note(`${nf(h.length)} mapped buildings around this flood, ${nf(s.risk.length)} of them reached.`);
}

// ---------- every frame
function update(dt) {
  S.time += dt; for (const w of S.waits.filter((q) => q.at <= S.time)) w.done(); S.waits = S.waits.filter((q) => q.at > S.time);
  for (const w of [...S.tweens]) { w.at += dt; const k = ease(Math.min(1, w.at / w.secs)); for (const p in w.to) w.obj[p] = w.from[p] + (w.to[p] - w.from[p]) * k; if (w.at >= w.secs) { S.tweens.splice(S.tweens.indexOf(w), 1); w.done(); } }
  if (S.rate) { S.t += S.rate * dt; if (S.t >= S.stop) { S.t = S.stop; S.rate = 0; } }
  $('play').classList.toggle('on', S.rate > 0); if (!S.scene || S.mode === 'world') return;
  const d = S.dots.slice(); if (S.walk) d.push(...trail(S.walk.P, S.t, [1, 1, 1], 9, 2)); if (S.drawRays) d.push(...S.drawRays()); walkerDots(d); view.dots = Float32Array.from(d); view.look.siren = S.siren;
  if (!$('hud').hidden) { const n = counts(S.t); document.querySelector('#hud dl').hidden = !n.all; $('mmss').textContent = mmss(S.t); if (S.siren !== null) { const o = outIfSiren(S.siren); hud(o, n.all - o, n.wet, 'warned in time', 'warned too late'); $('sirenText').textContent = `siren at ${mins(S.siren)} min: ${nf(o)} of ${nf(n.all)} homes get out`; $('siren').style.left = S.siren / S.end * 100 + '%'; const q = S.siren / S.end, w = $('sirenText').style; w.left = q < 0.16 ? '10px' : '50%'; w.transform = q < 0.16 ? 'none' : q > 0.84 ? 'translateX(-92%)' : 'translateX(-50%)'; } else hud(n.ok, n.late, n.wet, 'can still walk out', 'dry, but too late'); $('head').style.left = S.t / S.end * 100 + '%'; }
  view.draw(S.t, S.time); labels(); if (!$('here').hidden && S.bearing !== undefined) $('hereArrow').querySelector('path').style.transform = `rotate(${S.bearing + view.cam.yaw * 180 / Math.PI}deg)`, $('hereN').setAttribute('transform', `rotate(${view.cam.yaw * 180 / Math.PI})`);
}
function hud(ok, late, wet, a, b) { const set = (id, v) => { const e = $(id), t = nf(v); if (e.textContent !== t) e.textContent = t; }; set('nOk', ok); set('nLate', late); set('nWet', wet); const e = document.querySelectorAll('#hud dt'); if (e[0].textContent !== a) { e[0].textContent = a; e[1].textContent = b; } }
let prev = 0; const loop = (now) => { if (!film) { update(Math.min(0.05, (now - prev) / 1000)); prev = now; requestAnimationFrame(loop); } };
window.__app.advance = update;

// ---------- hands
const ptr = new Map(); let moved = 0, pinch = 0;
$('c').addEventListener('pointerdown', (e) => { $('c').setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; });
$('c').addEventListener('pointermove', (e) => { const p = ptr.get(e.pointerId); if (!p || !S.scene) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); ptr.set(e.pointerId, [e.clientX, e.clientY]); if (moved < 6) return; const c = view.cam; S.tweens = S.tweens.filter((w) => { if (w.obj === c) w.done(); return w.obj !== c; });
  if (ptr.size === 2) { const [a, b] = [...ptr.values()], l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) c.dist = clampD(c.dist * pinch / l); pinch = l; c.yaw -= dx * 0.002; return; }
  if (e.buttons === 2 || e.shiftKey || e.ctrlKey) { if (S.onTap) return; c.yaw -= dx * 0.006; c.pitch = Math.max(0.15, Math.min(1.57, c.pitch + dy * 0.005)); } else { const k = c.dist * 2 * Math.tan(view.fov / 2) / innerHeight, q = dy / Math.max(0.35, Math.sin(c.pitch)); c.x -= (dx * Math.cos(c.yaw) + q * Math.sin(c.yaw)) * k; c.y -= (-dx * Math.sin(c.yaw) + q * Math.cos(c.yaw)) * k; } });
const up = (e) => { if (!ptr.delete(e.pointerId) || moved >= 6 || !S.scene) return; const r = $('c').getBoundingClientRect(), g = view.pick(e.clientX - r.left, e.clientY - r.top); if (!g) return; if (S.onTap) S.onTap(g); else if (S.mode === 'explore') stand(...g); };
$('c').addEventListener('pointerup', up); $('c').addEventListener('pointercancel', (e) => ptr.delete(e.pointerId)); $('c').addEventListener('contextmenu', (e) => e.preventDefault());
const clampD = (d) => Math.max(350, Math.min(view.size * 2.2, d)); $('c').addEventListener('wheel', (e) => { e.preventDefault(); view.cam.dist = clampD(view.cam.dist * Math.exp(e.deltaY * 0.0011)); }, { passive: false });
const scrub = (e) => { const r = $('track').getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * S.end; };
$('track').addEventListener('pointerdown', (e) => { if (e.target.closest('#siren')) return; $('track').setPointerCapture(e.pointerId); S.rate = 0; S.t = scrub(e); }); $('track').addEventListener('pointermove', (e) => { if (e.buttons && !e.target.closest('#siren')) S.t = scrub(e); });
$('siren').addEventListener('pointerdown', (e) => { $('siren').setPointerCapture(e.pointerId); e.stopPropagation(); S.rate = 0; }); $('siren').addEventListener('pointermove', (e) => { if (!$('siren').hasPointerCapture(e.pointerId)) return; setSiren(scrub(e)); S.t = S.siren; }); $('siren').addEventListener('pointerup', () => play(75));
$('siren').addEventListener('keydown', (e) => { const k = { ArrowLeft: -60, ArrowRight: 60 }[e.key]; if (k) { setSiren(S.siren + k); S.t = S.siren; play(75); e.preventDefault(); } });
$('play').onclick = () => { if (S.rate) S.rate = 0; else { if (S.t >= S.end - 1) S.t = S.siren ?? 0; play(S.mode === 'explore' ? S.end / 45 : 62); } };
$('mark').onclick = $('goDerna').onclick = () => { S.onTap?.(null); story(); }; $('goWorld').onclick = () => { S.onTap?.(null); toWorld(); }; $('goLimits').onclick = () => $('limits').showModal();
if (location.hostname.endsWith('.github.io')) $('repo').href = `https://github.com/${location.hostname.split('.')[0]}/${location.pathname.split('/')[1]}`;
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => { const e = $(b.dataset.close); if (e.close) e.close(); else { e.hidden = true; S.dots = []; S.labels = S.labels.filter((l) => l.cls !== 'you' && l.cls !== 'good'); } };
for (const [k, v] of Object.entries(LANGS)) $('lang').add(new Option(v, k)); $('lang').value = LANGS[navigator.language?.slice(0, 2)] ? navigator.language.slice(0, 2) : 'en';
$('print').onclick = async () => { renderCard($('card'), S.card, $('lang').value); await document.fonts.ready; const i = $('card').querySelector('image'); if (i) await new Promise((r) => setTimeout(r, 60)); print(); };
$('find').oninput = () => { const q = $('find').value.trim().toLowerCase(); if (!dams || q.length < 2) return $('hits').replaceChildren(); const hit = []; dams.dams.forEach((d, i) => { const n = d[0].toLowerCase(), k = n.startsWith(q) ? 0 : n.includes(q) ? 1 : d[1].toLowerCase().includes(q) ? 2 : d[2].toLowerCase().startsWith(q) ? 3 : 9; if (k < 9) hit.push([k, -d[6], i]); }); hit.sort((a, b) => a[0] - b[0] || a[1] - b[1]); $('hits').replaceChildren(...hit.slice(0, 40).map(([, , i]) => { const d = dams.dams[i], li = document.createElement('li'), b = document.createElement('button'), s = document.createElement('small'); s.textContent = d[2]; b.append(title(d), s); b.onclick = () => { world.goto(i); choose(i); }; li.append(b); return li; })); };
$('form').onsubmit = (e) => { e.preventDefault(); breakDam(dams.dams[world.sel], +$('fH').value, +$('fV').value); }; world.onPick = choose; $('cancel').onclick = () => { worker?.terminate(); S.run++; $('busy').hidden = true; };
addEventListener('resize', () => { drawCurve(); if (S.mode === 'world') world.resize(); });
Object.assign(window.__app, { openFile: async (u) => open(unpack(await gunzip(u))), cityRun, sirenScene, story, explore, toWorld, breakDam, stand, choose, setSiren, play, fly, lookTo, say, open, counts, outIfSiren, straight, compassRays, cellOf, label, showBar, screen, trail, tween, wait, renderCard, route, HOME }); Object.defineProperty(window.__app, 'dams', { get: () => dams });

S.derna = unpack(await gunzip('data/derna.bin.gz')); S.derna.name = 'Upper dam, Wadi Derna'; await document.fonts.ready; window.__app.ready = true;
if (!film) { requestAnimationFrame((n) => { prev = n; loop(n); }); const go = new URLSearchParams(location.search).get('go'); if (go === 'world') { open(S.derna); toWorld(); } else if (go === 'explore') { open(S.derna); view.look.on = 1; explore(); } else story(); }
