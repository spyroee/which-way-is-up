// Ground preparation shared by the browser and the Node tools.
import { Heap } from './heap.js';

const R = 156543.03392804097; // metres per pixel at zoom 0 on the equator, for 256 px tiles
export const metresPerPixel = (lat, zoom) => R * Math.cos(lat * Math.PI / 180) / 2 ** zoom;
export function project(lat, lon, zoom) { // world pixel coordinates
  const n = 256 * 2 ** zoom;
  return [(lon + 180) / 360 * n, (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * n];
}
export function unproject(px, py, zoom) {
  const n = 256 * 2 ** zoom;
  return [Math.atan(Math.sinh(Math.PI * (1 - 2 * py / n))) * 180 / Math.PI, px / n * 360 - 180];
}
export const terrarium = (r, g, b) => r * 256 + g + b / 256 - 32768;

// Lowest ground close to the dam: the downstream toe, where the breach lets the water out.
export function findToe({ nx, ny, dx, z }, cx, cy, radius = 350) {
  const r = Math.max(3, Math.round(radius / dx)); let best = -1;
  for (let y = Math.max(1, cy - r); y <= Math.min(ny - 2, cy + r); y++) for (let x = Math.max(1, cx - r); x <= Math.min(nx - 2, cx + r); x++) {
    if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
    const i = y * nx + x; if (best < 0 || z[i] < z[best]) best = i;
  }
  return best;
}

// The easiest way for water to get from `start` to the map edge or the sea (priority flood).
export function drainPath({ nx, ny, z }, start, sink) {
  const N = nx * ny, parent = new Int32Array(N).fill(-2), heap = new Heap(8192);
  for (let i = 0; i < N; i++) if (sink[i]) { parent[i] = -1; heap.push(z[i], i); }
  while (heap.n) {
    const i = heap.pop(), key = heap.key; if (i === start) break;
    const x = i % nx, y = (i / nx) | 0;
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const X = x + k, Y = y + j; if ((!j && !k) || X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
      const m = Y * nx + X; if (parent[m] !== -2) continue;
      parent[m] = i; heap.push(Math.max(key, z[m]) + (j && k ? 1e-3 : 0), m);
    }
  }
  const path = []; for (let i = start; i >= 0 && path.length < N; i = parent[i]) path.push(i);
  return path;
}

// Space radar sees bridges, walls and gorge sides as solid ground and would hold water back where a
// river really runs. Cut a channel along the path that never climbs. Dams further down are cut too:
// the worst case is that they fail as well.
export function carveChannel({ nx, ny, z }, path, width = 1) {
  let level = z[path[0]], cut = 0;
  for (const i of path) {
    if (z[i] <= level) { level = z[i]; continue; }
    cut = Math.max(cut, z[i] - level);
    const x = i % nx, y = (i / nx) | 0;
    for (let j = -width; j <= width; j++) for (let k = -width; k <= width; k++) {
      const X = x + k, Y = y + j; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
      const m = Y * nx + X; if (z[m] > level) z[m] = level;
    }
  }
  return cut;
}

// Where water leaves the map: the outer ring, plus any large connected area at or below sea level.
export function makeSink({ nx, ny, z }) {
  const N = nx * ny, sink = new Uint8Array(N), seen = new Uint8Array(N), stack = new Int32Array(N);
  for (let s = 0; s < N; s++) {
    if (seen[s] || z[s] > 0) continue;
    let top = 0, n = 0; stack[top++] = s; seen[s] = 1; const start = [];
    while (top) {
      const i = stack[--top]; start.push(i); n++; const x = i % nx, y = (i / nx) | 0;
      if (x > 0 && !seen[i - 1] && z[i - 1] <= 0) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < nx - 1 && !seen[i + 1] && z[i + 1] <= 0) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && !seen[i - nx] && z[i - nx] <= 0) { seen[i - nx] = 1; stack[top++] = i - nx; }
      if (y < ny - 1 && !seen[i + nx] && z[i + nx] <= 0) { seen[i + nx] = 1; stack[top++] = i + nx; }
    }
    if (n > 0.005 * N) for (const i of start) sink[i] = 1;
  }
  const sea = sink.slice();
  for (let x = 0; x < nx; x++) { sink[x] = 1; sink[(ny - 1) * nx + x] = 1; }
  for (let y = 0; y < ny; y++) { sink[y * nx] = 1; sink[y * nx + nx - 1] = 1; }
  return { sink, sea };
}
