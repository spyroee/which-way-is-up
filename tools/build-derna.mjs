// node tools/build-derna.mjs <data dir>   Runs the 2023 flood once and stores it as data/derna.bin.gz
import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
import { ground, cellOf, DAM, Z, X0, Y0 } from './derna-ground.mjs'; import { prepare, runAll, condense } from '../js/run.js'; import { pack } from '../js/pack.js';
const dir = process.argv[2], g = ground(dir), dam = cellOf(...DAM), p = prepare(g, Math.floor(dam[0]), Math.floor(dam[1]));
const r = runAll(p, { V: 21.35e6, H: 75, manning: 0.04, maxHours: 1.5, every: 20 });
const city = [[32.735, 22.6], [32.785, 22.68]].map((c) => cellOf(...c)), out = condense(p, r, { pad: 48, keep: [dam, ...city] });
const rel = ([x, y]) => [x - out.ox, y - out.oy], inside = ([x, y]) => x >= 0 && y >= 0 && x < out.nx && y < out.ny;
const b = JSON.parse(readFileSync(`${dir}/derna_bld.json`)).elements.map((e) => rel(cellOf(e.center.lat, e.center.lon))).filter(inside);
out.homes = Uint16Array.from(b.flatMap(([x, y]) => [Math.round(x * 64), Math.round(y * 64)]));
out.places = JSON.parse(readFileSync(`${dir}/derna_poi.json`)).elements.filter((e) => e.tags?.name && e.tags.amenity).map((e) => { const [x, y] = rel(cellOf(e.lat ?? e.center.lat, e.lon ?? e.center.lon)); return { n: e.tags.name, en: e.tags['name:en'] || '', k: e.tags.amenity, x: +x.toFixed(2), y: +y.toFixed(2) }; }).filter((q) => inside([q.x, q.y]));
out.zoom = Z; out.wx = X0 * 256 + out.ox; out.wy = Y0 * 256 + out.oy; out.dam = rel(dam).map((v) => +v.toFixed(2)); out.V = 21.35e6; out.H = 75; out.name = 'Abu Mansour dam, Derna'; out.country = 'LY'; out.manning = 0.04;
const bin = pack(out), gz = gzipSync(bin, { level: 9 }); writeFileSync('data/derna.bin.gz', gz);
console.log(out.nx, 'x', out.ny, 'cells,', b.length, 'buildings,', out.places.length, 'places,', out.times.length, 'frames,', out.ids.length, 'blocks,', (bin.length / 1e6).toFixed(1), 'MB raw,', (gz.length / 1e6).toFixed(2), 'MB gz, source', out.source % out.nx, (out.source / out.nx) | 0);
