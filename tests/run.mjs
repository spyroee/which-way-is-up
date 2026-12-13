// node tests/run.mjs        Checks the physics and the escape search against known answers.
import { Flood, G } from '../js/solver.js';
import { breach } from '../js/breach.js';
import { lastCall, route, tobler } from '../js/escape.js';
import { carveChannel, drainPath, makeSink, project, unproject } from '../js/terrain.js';
import { readTile, homesAndPlaces } from '../js/osm.js';

let failed = 0;
const check = (name, ok, detail) => { if (!ok) failed++; console.log(`${ok ? 'pass' : 'FAIL'}  ${name}  ${detail}`); };

{ // 1. Dam break onto dry ground has an exact solution (Ritter, 1892).
  const nx = 800, ny = 5, dx = 1, h0 = 10, z = new Float32Array(nx * ny), f = new Flood({ nx, ny, dx, z, manning: 0 });
  for (let y = 0; y < ny; y++) for (let x = 0; x < 400; x++) f.addWater(y * nx + x, h0);
  const T = 12; f.runUntil(T); const c0 = Math.sqrt(G * h0); let err = 0, sum = 0;
  for (let x = 0; x < nx; x++) {
    const s = (x + 0.5 - 400) / T, exact = s <= -c0 ? h0 : s >= 2 * c0 ? 0 : (2 * c0 - s) ** 2 / (9 * G);
    err += Math.abs(f.h[2 * nx + x] - exact); sum += exact;
  }
  check('dam break on dry bed vs Ritter 1892', err / sum < 0.03, `mean depth error ${(100 * err / sum).toFixed(2)} %`);
  check('water is conserved', Math.abs(f.volume() / f.volIn - 1) < 1e-6, `balance off by ${(100 * (f.volume() / f.volIn - 1)).toExponential(1)} %`);
}
{ // 2. A still lake over rough ground must stay still.
  const nx = 64, ny = 64, z = new Float32Array(nx * ny).map((_, i) => 4 * Math.sin(i * 0.37) + 3 * Math.cos((i / nx | 0) * 0.5));
  const f = new Flood({ nx, ny, dx: 30, z }); for (let i = 0; i < z.length; i++) if (z[i] < 2) f.addWater(i, 2 - z[i]);
  f.runUntil(600); let v = 0; for (let i = 0; i < z.length; i++) if (f.h[i] > 0.01) v = Math.max(v, Math.hypot(f.hu[i], f.hv[i]) / f.h[i]);
  check('still lake over rough ground stays still', v < 1e-6, `fastest current after 10 min ${v.toExponential(1)} m/s`);
}
{ // 3. Steady flow down an even slope must settle at Manning's depth.
  const nx = 200, ny = 6, dx = 10, S = 0.01, n = 0.045, q = 5, z = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) z[y * nx + x] = 50 - x * dx * S;
  const sink = new Uint8Array(nx * ny); for (let y = 0; y < ny; y++) sink[y * nx + nx - 1] = 1;
  const f = new Flood({ nx, ny, dx, z, manning: n, sink });
  f.sources.push({ cells: Array.from({ length: ny }, (_, y) => y * nx + 1), q: () => q * ny * dx });
  f.runUntil(2400); const exact = (q * n / Math.sqrt(S)) ** 0.6, got = f.h[2 * nx + 120];
  check('steady river vs Manning depth', Math.abs(got / exact - 1) < 0.05, `${got.toFixed(3)} m, theory ${exact.toFixed(3)} m`);
}
{ // 4. The breach releases exactly the reservoir.
  const b = breach(21.35e6, 75); let s = 0; for (let t = 0; t < b.length; t += 0.5) s += b.q(t + 0.25) * 0.5;
  check('breach releases the whole reservoir', Math.abs(s / 21.35e6 - 1) < 1e-4, `${(s / 1e6).toFixed(2)} of 21.35 million m3, peak ${Math.round(b.peak)} m3/s`);
}
{ // 5. Last call on a corridor where it can be worked out by hand.
  const nx = 60, ny = 9, dx = 30, z = new Float32Array(nx * ny), arrival = new Float32Array(nx * ny).fill(Infinity);
  for (let y = 0; y < ny; y++) for (let x = 0; x < 40; x++) arrival[y * nx + x] = 2000; // safe from x = 40 on (+1 margin)
  const { last, next } = lastCall({ nx, ny, dx, z, arrival, pace: 1 }), i = 4 * nx + 20, w = 30 / tobler(0);
  // 21 steps to x = 41; the step off the last wet cell (39 -> 40) must start before 2000 s, 19 steps earlier at x = 20
  const exact = 2000 - 19 * w;
  check('last call by hand', Math.abs(last[i] - exact) < 0.5, `${last[i].toFixed(1)} s, by hand ${exact.toFixed(1)} s`);
  const r = route({ nx, dx, z, next }, i, 1); check('route is the straight line out', r.cells.length === 22, `${r.length} m`);
}
{ // 6. No route may ever be overtaken: replay 300 random walks, leaving at the last second.
  const nx = 80, ny = 80, dx = 20, z = new Float32Array(nx * ny), arrival = new Float32Array(nx * ny).fill(Infinity);
  let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { z[y * nx + x] = 12 * Math.sin(x / 9) * Math.cos(y / 11) + x * 0.4; if (Math.hypot(x - 35, y - 40) < 27 + 4 * Math.sin(y)) arrival[y * nx + x] = 200 + 25 * Math.hypot(x - 35, y - 66) + 60 * rnd(); }
  const { last, next } = lastCall({ nx, ny, dx, z, arrival, pace: 0.8 }); let bad = 0, n = 0, inZone = 0, labelled = 0;
  for (let i = 0; i < nx * ny; i++) if (arrival[i] < Infinity) { inZone++; if (last[i] > -Infinity) labelled++; }
  check('every endangered cell gets an answer', labelled === inZone, `${labelled} of ${inZone}`);
  while (n < 300) { const i = (rnd() * nx * ny) | 0; if (!(last[i] < Infinity) || last[i] === -Infinity) continue; n++;
    let t = last[i], c = i; while (next[c] >= 0) { const j = next[c], run = dx * ((j % nx !== c % nx) && ((j / nx | 0) !== (c / nx | 0)) ? Math.SQRT2 : 1); t += run / (tobler((z[j] - z[c]) / run) * 0.8); if (t > arrival[j] + 0.01) { bad++; break; } c = j; } }
  check('300 last-second walkers all reach safety', bad === 0, `${bad} caught by the water`);
}
{ // 7. A wall across a valley is cut, and the channel never climbs.
  const nx = 40, ny = 21, z = new Float32Array(nx * ny); for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) z[y * nx + x] = 100 - x + Math.abs(y - 10) * 5 + (x === 20 ? 30 : 0);
  const g = { nx, ny, z }, { sink } = makeSink(g), path = drainPath(g, 10 * nx + 5, sink); carveChannel(g, path); let up = 0; for (let i = 1; i < path.length; i++) up = Math.max(up, z[path[i]] - z[path[i - 1]]);
  check('channel through a downstream wall never climbs', up <= 0, `${path.length} cells`);
}
{ const [x, y] = project(32.6594, 22.5771, 12), [la, lo] = unproject(x, y, 12); check('map projection round trip', Math.hypot(la - 32.6594, lo - 22.5771) < 1e-9, 'ok'); }
{ // 8. The map tile reader, on a tile written here by hand: one building with a courtyard, one that belongs to the next tile.
  const num = (v) => { const o = []; do { o.push((v & 127) | (v > 127 ? 128 : 0)); v >>>= 7; } while (v); return o; }, part = (f, b) => [...num(f * 8 + 2), ...num(b.length), ...b], zig = (n) => num(n < 0 ? -2 * n - 1 : 2 * n);
  const ring = (P, from) => { let [x, y] = from; const o = [...num(9)]; P.forEach(([a, b], i) => { if (i === 1) o.push(...num((P.length - 1) * 8 + 2)); o.push(...zig(a - x), ...zig(b - y)); x = a; y = b; }); from[0] = x; from[1] = y; return [...o, ...num(15)]; }, at = [0, 0], at2 = [0, 0];
  const a = [...ring([[1000, 1000], [1400, 1000], [1400, 1200], [1000, 1200]], at), ...ring([[1100, 1050], [1100, 1150], [1300, 1150], [1300, 1050]], at)], b = ring([[4100, 10], [4130, 10], [4130, 40], [4100, 40]], at2), building = (g) => part(2, [...num(24), 3, ...part(4, g)]);
  const tile = Uint8Array.from(part(3, [...part(1, [...new TextEncoder().encode('buildings')]), ...building(a), ...building(b), ...num(40), ...num(4096)])), t = readTile(tile.buffer, ['buildings']).buildings;
  const arrival = new Float32Array(256 * 256).fill(Infinity); arrival[200 * 256 + 200] = 60; const r = await homesAndPlaces({ nx: 256, ny: 256, wx: 256 * 8000, wy: 256 * 5000, zoom: 14, arrival }, { get: async (u) => ({ ok: true, arrayBuffer: async () => u.endsWith('/14/8000/5000.mvt') ? tile.buffer : new ArrayBuffer(0) }) });
  check('map tile reader finds the one building', t.size === 4096 && t.items.length === 2 && r.homes.length === 2 && r.homes[0] === 75 * 64 && r.homes[1] === Math.round(1100 / 16 * 64), `${r.homes.length / 2} home at ${r.homes[0] / 64}, ${r.homes[1] / 64}`);
}
console.log(failed ? `\n${failed} FAILED` : '\nall passed'); process.exit(failed ? 1 : 0);
