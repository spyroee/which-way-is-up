// One simulation from ground + dam to everything the page shows. Used by the worker and by the tools.
import { Flood, BLOCK } from './solver.js';
import { breach } from './breach.js';
import { findToe, drainPath, carveChannel, makeSink } from './terrain.js';

export const FAST_RISE = 360; // s. Worst case: the breach is fully open after 6 minutes.
export const quant = (h) => h <= 0.02 ? 0 : Math.min(255, Math.max(1, Math.round(Math.sqrt(h) * 36)));
export const dequant = (q) => (q / 36) ** 2;

export function prepare(g, cx, cy) {
  const { sink, sea } = makeSink(g), low = findToe(g, cx, cy), path = drainPath(g, low, sink);
  // If the lowest ground lies on the reservoir side, follow the river through the dam and start just below it.
  let k = 0, best = Infinity;
  for (let i = 0; i < Math.min(path.length, 80); i++) {
    const d = (path[i] % g.nx - cx) ** 2 + (((path[i] / g.nx) | 0) - cy) ** 2; if (d < best) { best = d; k = i; }
  }
  if (k > 0) k = Math.min(path.length - 1, k + Math.max(2, Math.round(90 / g.dx)));
  const river = path.slice(k), cut = carveChannel(g, river);
  return { ...g, sink, sea, river, source: river[0], cut };
}

export function hydrograph(V, H, rise = FAST_RISE) { // Froehlich 1995 peak, chosen opening time, exact volume
  const b = breach(V, H), tp = Math.min(rise, b.length / 2);
  return { ...b, rise: tp, q: (t) => t <= 0 || t >= b.length ? 0 : t < tp ? b.peak * t / tp : b.peak * (b.length - t) / (b.length - tp) };
}

export function* simulate(p, { V, H, manning = 0.04, rise = FAST_RISE, maxHours = 3, every = 30, quiet = 1200, budgetMs = Infinity }) {
  const { nx, ny, dx, z, sink, source } = p, hyd = hydrograph(V, H, rise);
  const f = new Flood({ nx, ny, dx, z, manning, sink });
  f.sources.push({ cells: [source, source + 1, source - 1, source + nx, source - nx], q: hyd.q });
  const frames = [], t0 = Date.now(); let reached = 0, lastNews = 0, capped = false;
  const snap = () => {
    const ids = [], data = [];
    for (const b of f.active) {
      const x0 = (b % f.bx) * BLOCK, y0 = ((b / f.bx) | 0) * BLOCK, q = new Uint8Array(BLOCK * BLOCK); let any = 0;
      for (let y = 0; y < BLOCK && y0 + y < ny; y++) for (let x = 0; x < BLOCK && x0 + x < nx; x++) any |= q[y * BLOCK + x] = quant(f.h[(y0 + y) * nx + x0 + x]);
      if (any) { ids.push(b); data.push(q); }
    }
    frames.push({ t: f.t, ids, data });
  };
  snap();
  while (f.t < maxHours * 3600) {
    f.runUntil(f.t + every); snap();
    let n = 0; for (const b of f.active) { const x0 = (b % f.bx) * BLOCK, y0 = ((b / f.bx) | 0) * BLOCK; for (let y = y0; y < Math.min(y0 + BLOCK, ny); y++) for (let x = x0; x < Math.min(x0 + BLOCK, nx); x++) if (f.arrival[y * nx + x] < Infinity) n++; }
    if (n > reached) { if (n > reached * 1.002) lastNews = f.t; reached = n; }
    yield { t: f.t, cells: n, frames, flood: f };
    if (f.t > hyd.rise * 2 && f.t - lastNews > quiet) break;
    if (Date.now() - t0 > budgetMs) { capped = true; break; }
  }
  return { frames, flood: f, hyd, arrival: f.arrival, hmax: f.hmax, vmax: f.vmax, ms: Date.now() - t0, capped };
}
export function runAll(p, o, tick) { const it = simulate(p, o); for (;;) { const r = it.next(); if (r.done) return r.value; if (tick) tick(r.value); } }
