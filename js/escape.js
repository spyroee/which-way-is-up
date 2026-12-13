// The last-call field: for every cell, the latest moment you can start walking and still reach
// ground the water never touches, without the water crossing your path on the way.
//
// Solved backwards from safe ground with a best-first search. For a step from x to a neighbour y:
//     last(x) = min( arrival(x),  max over y of  min(last(y), arrival(y)) - walk(x -> y) )
// Each label only ever gets earlier along a path, so popping the latest label first is optimal.
//
// The zone where  last(x) < now < arrival(x)  is the shadow: still dry, already too late on foot.

import { Heap } from './heap.js';

// Walking speed on a slope (Tobler's hiking function), m/s. slope = rise / run, signed.
export function tobler(slope) { return 6 * Math.exp(-3.5 * Math.abs(slope + 0.05)) / 3.6; }

const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];

/**
 * @param pace   multiplies walking speed. 1 = fit adult on a path; 0.6 = family at night
 * @param margin cells between "safe" and the furthest water
 */
export function lastCall({ nx, ny, dx, z, arrival, sea = null, pace = 0.6, margin = 1, maxSlope = 1.0, rise = 0, hmax = null }) {
  const N = nx * ny, last = new Float32Array(N).fill(-Infinity), next = new Int32Array(N).fill(-1);
  const wetNear = new Uint8Array(N); // flooded, or within `margin` cells of flooded
  let x0 = nx, x1 = -1, y0 = ny, y1 = -1;
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) if (arrival[y * nx + x] < Infinity) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    for (let j = -margin; j <= margin; j++) for (let i = -margin; i <= margin; i++) {
      const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < nx && Y < ny) wetNear[Y * nx + X] = 1;
    }
  }
  if (x1 < 0) return { last: last.fill(Infinity), next, safe: wetNear };
  const heap = new Heap(4096), done = new Uint8Array(N);
  const isSafe = (i) => !wetNear[i] && !(sea !== null && sea[i]);
  const relax = (i, label) => { // i just became final with this label: offer it to its neighbours
    const x = i % nx, y = (i / nx) | 0, gate = Math.min(label, arrival[i]);
    for (let d = 0; d < 8; d++) {
      const X = x + DX[d], Y = y + DY[d]; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
      const j = Y * nx + X; if (done[j] || !wetNear[j] || (sea !== null && sea[j])) continue;
      const run = dx * (d < 4 ? 1 : Math.SQRT2), slope = (z[i] - z[j]) / run; // walking j -> i
      if (Math.abs(slope) > maxSlope) continue;
      const walk = run / (tobler(slope) * pace);
      // stepping onto safe ground has no deadline of its own; the deadline is the water at your feet
      const t = Math.min(arrival[j], gate - walk);
      if (t > last[j]) { last[j] = t; next[j] = i; heap.push(-last[j], j); } // push the stored (rounded) label
    }
  };
  // seeds: every safe cell that touches the endangered zone
  for (let y = Math.max(0, y0 - margin - 1); y <= Math.min(ny - 1, y1 + margin + 1); y++)
    for (let x = Math.max(0, x0 - margin - 1); x <= Math.min(nx - 1, x1 + margin + 1); x++) {
      const i = y * nx + x; if (isSafe(i)) relax(i, Infinity);
    }
  while (heap.n) { const i = heap.pop(); if (done[i] || -heap.key < last[i]) continue; done[i] = 1; relax(i, last[i]); }
  for (let i = 0; i < N; i++) if (isSafe(i)) last[i] = Infinity;
  return { last, next, safe: wetNear };
}

// Follow the route from a cell to safe ground. Returns cells, length in metres, seconds and climb.
export function route({ nx, dx, z, next }, start, pace = 0.6) {
  const cells = [start]; let i = start, len = 0, time = 0;
  for (let guard = 0; next[i] >= 0 && guard < 20000; guard++) {
    const j = next[i], diag = (j % nx !== i % nx) && (((j / nx) | 0) !== ((i / nx) | 0));
    const run = dx * (diag ? Math.SQRT2 : 1);
    len += run; time += run / (tobler((z[j] - z[i]) / run) * pace); cells.push(j); i = j;
  }
  return { cells, length: len, time, climb: z[i] - z[start], end: i };
}
