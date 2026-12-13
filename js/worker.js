// Any dam: fetch open terrain, prepare it, run the flood, send back the compact result.
import { prepare, simulate, condense } from './run.js';
import { project, metresPerPixel, terrarium } from './terrain.js';

// Bigger reservoirs travel further, so they get a wider map with larger cells.
const zoomFor = (Mm3) => Mm3 < 4 ? 13 : Mm3 < 120 ? 12 : Mm3 < 3000 ? 11 : 10, N = 4;

self.onmessage = async ({ data: { lat, lon, V, H } }) => {
  try {
    const zoom = zoomFor(V / 1e6), [px, py] = project(lat, lon, zoom), tx = Math.round(px / 256 - N / 2), ty = Math.round(py / 256 - N / 2), nx = N * 256, ny = N * 256, z = new Float32Array(nx * ny);
    let got = 0; postMessage({ stage: 'ground', p: 0 });
    await Promise.all(Array.from({ length: N * N }, async (_, k) => {
      const a = k % N, b = (k / N) | 0, w = 2 ** zoom, x = ((tx + a) % w + w) % w;
      const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${x}/${ty + b}.png`); if (!r.ok) throw new Error('The terrain server did not answer (' + r.status + ').');
      const img = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), c = new OffscreenCanvas(256, 256), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, 256, 256).data;
      for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) { const q = (j * 256 + i) * 4; z[(b * 256 + j) * nx + a * 256 + i] = terrarium(d[q], d[q + 1], d[q + 2]); }
      postMessage({ stage: 'ground', p: ++got / (N * N) });
    }));
    postMessage({ stage: 'valley', p: 0 });
    const dx = metresPerPixel(lat, zoom), cx = px - tx * 256, cy = py - ty * 256, p = prepare({ nx, ny, dx, z }, Math.floor(cx), Math.floor(cy));
    const maxHours = V > 1e9 ? 12 : V > 1e8 ? 8 : 5, every = V > 1e8 ? 120 : 30, it = simulate(p, { V, H, maxHours, every, quiet: 1500, budgetMs: 45000 }); let r, last = 0;
    for (;;) { r = it.next(); if (r.done) break; if (Date.now() - last > 120) { last = Date.now(); postMessage({ stage: 'water', t: r.value.t, km2: r.value.cells * dx * dx / 1e6, updates: r.value.flood.cells, p: Math.min(0.97, r.value.t / (maxHours * 3600)) }); } }
    const o = condense(p, r.value, { pad: 40, keep: [[cx, cy]] }); o.zoom = zoom; o.wx = tx * 256 + o.ox; o.wy = ty * 256 + o.oy; o.dam = [cx - o.ox, cy - o.oy]; o.V = V; o.H = H; o.manning = 0.04; o.updates = r.value.flood.cells;
    postMessage({ stage: 'done', o }, Object.values(o).filter(ArrayBuffer.isView).map((v) => v.buffer));
  } catch (e) { postMessage({ stage: 'error', message: e.message || String(e) }); }
};
