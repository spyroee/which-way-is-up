// node tools/validate.mjs <data dir>   Derna, 2023: compare with what was measured and published.
import { readFileSync } from 'node:fs';
import { ground, cellOf, DAM } from './derna-ground.mjs'; import { prepare, runAll } from '../js/run.js';
const dir = process.argv[2], bld = JSON.parse(readFileSync(`${dir}/derna_bld.json`)).elements.map((e) => [e.center.lat, e.center.lon]);
const V = 21.35e6, H = 75, rows = [];
for (const [name, manning, rise] of [['base', 0.04, 360], ['smooth', 0.03, 360], ['rough', 0.06, 360], ['slow breach', 0.04, 1243]]) {
  const g = ground(dir), [cx, cy] = cellOf(...DAM).map(Math.floor), p = prepare(g, cx, cy), r = runAll(p, { V, H, manning, rise, maxHours: 2.5 }), { nx, ny, dx } = g;
  const near = (la, lo, R = 2) => { const [x, y] = cellOf(la, lo).map(Math.floor); let a = Infinity, h = 0; for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) { const i = (y + j) * nx + x + k; a = Math.min(a, r.arrival[i]); h = Math.max(h, r.hmax[i]); } return [a / 60, h]; };
  const yc = cellOf(32.745, 22.63)[1]; let city = 0; for (let i = 0; i < nx * ny; i++) if (r.arrival[i] < Infinity && ((i / nx) | 0) < yc) city++;
  let hit = 0; for (const [la, lo] of bld) { const [x, y] = cellOf(la, lo).map(Math.floor); if (r.arrival[y * nx + x] < Infinity) hit++; }
  const [ae] = near(32.74522, 22.62784), [am, hm] = near(32.76162, 22.64242);
  rows.push({ name, manning, riseMin: rise / 60, peak: Math.round(r.hyd.peak), entranceMin: +ae.toFixed(1), sahabaMin: +am.toFixed(1), sahabaDepth: +hm.toFixed(1), cityKm2: +(city * dx * dx / 1e6).toFixed(2), buildings: hit, simH: +(r.flood.t / 3600).toFixed(2), sec: +(r.ms / 1000).toFixed(1), cut: +p.cut.toFixed(1), src: `${p.source % nx - cx},${((p.source / nx) | 0) - cy}` });
}
console.table(rows);
console.log('Published: arrival at the city about 30 min (local reports) and 27 min (JRC model); flooded city 3.1 km2 (UNOSAT), 3.3 km2 (Copernicus);\nbuildings damaged 3,087 (UN-Habitat), 2,271 reached in the model of Armon et al. 2025.');
