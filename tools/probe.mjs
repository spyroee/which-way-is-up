// Look at the Derna ground and run the flood once, printing what matters.
import { readFileSync } from 'node:fs'; import { readPng } from './png.mjs';
import { project, metresPerPixel, terrarium, findToe, carveChannel, makeSink } from '../js/terrain.js';
import { Flood } from '../js/solver.js'; import { breach } from '../js/breach.js';
const dir = process.argv[2], Z = 12, X0 = 2303, X1 = 2306, Y0 = 1651, Y1 = 1655, nx = (X1 - X0 + 1) * 256, ny = (Y1 - Y0 + 1) * 256, z = new Float32Array(nx * ny);
for (let ty = Y0; ty <= Y1; ty++) for (let tx = X0; tx <= X1; tx++) { const p = readPng(readFileSync(`${dir}/dem12/12_${tx}_${ty}.png`)); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = (y * 256 + x) * p.bpp; z[((ty - Y0) * 256 + y) * nx + (tx - X0) * 256 + x] = terrarium(p.data[i], p.data[i + 1], p.data[i + 2]); } }
const at = (la, lo) => { const [a, b] = project(la, lo, Z); return [Math.floor(a - X0 * 256), Math.floor(b - Y0 * 256)]; };
const dx = metresPerPixel(32.71, Z), [cx, cy] = at(32.6594, 22.5771), g = { nx, ny, dx, z };
console.log('grid', nx, ny, 'dx', dx.toFixed(2), 'dam cell', cx, cy);
for (let y = cy - 8; y <= cy + 8; y++) console.log(Array.from({ length: 19 }, (_, k) => String(Math.round(z[y * nx + cx - 9 + k])).padStart(4)).join(''));
const { sink, sea } = makeSink(g), toe = findToe(g, cx, cy); console.log('toe', toe % nx, (toe / nx) | 0, 'z', z[toe], 'sea cells', sea.reduce((a, b) => a + b, 0));
const { path, deepestCut } = carveChannel(g, toe, sink); console.log('channel', path.length, 'cells', (path.length * dx / 1000).toFixed(1), 'km, deepest cut', deepestCut.toFixed(1), 'm');
const V = 21.35e6, b = breach(V, +(process.argv[3] || 60)); console.log('breach peak', Math.round(b.peak), 'rise min', (b.rise / 60).toFixed(1), 'length min', (b.length / 60).toFixed(1));
const f = new Flood({ nx, ny, dx, z, manning: +(process.argv[4] || 0.04), sink }); const tx = toe % nx, ty = (toe / nx) | 0; f.sources.push({ cells: [toe, toe + 1, toe - 1, toe + nx, toe - nx], q: b.q });
const t0 = Date.now(); f.runUntil(2 * 3600); const s = (Date.now() - t0) / 1000;
const ent = at(32.74522, 22.62784), show = (n, la, lo) => { const [x, y] = at(la, lo); let a = Infinity, h = 0; for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) { const i = (y + j) * nx + x + k; a = Math.min(a, f.arrival[i]); h = Math.max(h, f.hmax[i]); } console.log(n.padEnd(28), 'arrival', (a / 60).toFixed(1), 'min  max depth', h.toFixed(1), 'm  ground', z[y * nx + x].toFixed(0)); };
show('city entrance', 32.74522, 22.62784); show('Sahaba mosque', 32.76162, 22.64242); show('old mosque', 32.76401, 22.64103); show('JRC pt G', 32.764915, 22.650846); show('Red Crescent', 32.76385, 22.65007); show('hospital', 32.7541, 22.6412);
let wet = 0, city = 0; const [, yc] = at(32.745, 22.63); for (let i = 0; i < nx * ny; i++) if (f.arrival[i] < Infinity) { wet++; if (((i / nx) | 0) < yc) city++; }
console.log('flooded km2 total', (wet * dx * dx / 1e6).toFixed(2), 'city (N of 32.745)', (city * dx * dx / 1e6).toFixed(2), '| steps', f.steps, 'seconds', s.toFixed(1), 'Mcells/s', (f.cells / s / 1e6).toFixed(1), '| left in map', (f.volume() / 1e6).toFixed(2), 'to sea', (f.volOut / 1e6).toFixed(2), 'in', (f.volIn / 1e6).toFixed(2));
