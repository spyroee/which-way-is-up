// 2D shallow-water solver. Pure JavaScript, no dependencies, runs in Node and in a Web Worker.
//
// First-order finite volumes, HLL fluxes, hydrostatic reconstruction (Audusse et al. 2004) so that
// still water stays still over any ground, and semi-implicit Manning friction.
// Only blocks of the map that are wet, or next to wet, are computed.

const G = 9.81;
const B = 16;            // block size in cells
const DRY = 1e-3;        // metres: below this a cell carries no momentum

export class Flood {
  constructor({ nx, ny, dx, z, manning = 0.045, sink = null }) {
    this.nx = nx; this.ny = ny; this.dx = dx; this.z = z; this.n2 = manning * manning;
    const N = nx * ny;
    this.h = new Float64Array(N); this.hu = new Float64Array(N); this.hv = new Float64Array(N);
    this.dh = new Float64Array(N); this.dqx = new Float64Array(N); this.dqy = new Float64Array(N);
    this.arrival = new Float32Array(N).fill(Infinity); // first time the cell is dangerous, seconds
    this.hmax = new Float32Array(N);
    this.vmax = new Float32Array(N);
    this.sink = sink;                                  // Uint8Array: 1 = sea or map edge, water leaves here
    this.bx = Math.ceil(nx / B); this.by = Math.ceil(ny / B);
    this.wet = new Uint8Array(this.bx * this.by);
    this.active = [];
    this.t = 0; this.steps = 0; this.volIn = 0; this.volOut = 0;
    this.cells = 0;                                    // cell updates done, for the speed read-out
    this.danger = 0.3;                                 // metres of water that stop a person walking
    this.sources = [];                                 // [{cells:[i...], q:(t)=>m3/s}]
    this._age = 99;
  }

  addWater(i, depth) { this.h[i] += depth; this.volIn += depth * this.dx * this.dx; this._age = 99; }

  _refreshBlocks() {
    const { nx, ny, bx, by, wet, h } = this;
    const prev = this.active.length ? this.active : null;
    const mark = (b) => { // does this block hold water?
      const x0 = (b % bx) * B, y0 = ((b / bx) | 0) * B, x1 = Math.min(x0 + B, nx), y1 = Math.min(y0 + B, ny);
      for (let y = y0; y < y1; y++) for (let i = y * nx + x0, e = y * nx + x1; i < e; i++) if (h[i] > 0) return 1;
      return 0;
    };
    wet.fill(0);
    if (prev) for (const b of prev) wet[b] = mark(b); else for (let b = 0; b < wet.length; b++) wet[b] = mark(b);
    for (const s of this.sources) for (const i of s.cells) wet[((i / nx | 0) / B | 0) * bx + ((i % nx) / B | 0)] = 1;
    const out = [];
    for (let y = 0; y < by; y++) for (let x = 0; x < bx; x++) {
      let on = 0;
      for (let j = -1; j <= 1 && !on; j++) for (let k = -1; k <= 1; k++) {
        const X = x + k, Y = y + j;
        if (X >= 0 && Y >= 0 && X < bx && Y < by && wet[Y * bx + X]) { on = 1; break; }
      }
      if (on) out.push(y * bx + x);
    }
    this.active = out; this._age = 0;
  }

  step(dtMax = 5) {
    const { nx, ny, dx, z, h, hu, hv, dh, dqx, dqy, bx, sink } = this;
    if (this._age >= 8) this._refreshBlocks();
    this._age++;
    const act = this.active, sqrt = Math.sqrt;

    // time step from the fastest wave
    let smax = 1e-6;
    for (const b of act) {
      const x0 = (b % bx) * B, y0 = ((b / bx) | 0) * B, x1 = Math.min(x0 + B, nx), y1 = Math.min(y0 + B, ny);
      for (let y = y0; y < y1; y++) for (let i = y * nx + x0, e = y * nx + x1; i < e; i++) {
        const hi = h[i]; if (hi <= DRY) continue;
        const c = sqrt(G * hi), a = Math.abs(hu[i]) / hi + c, bb = Math.abs(hv[i]) / hi + c, s = a > bb ? a : bb;
        if (s > smax) smax = s;
      }
    }
    const dt = Math.min(dtMax, 0.4 * dx / smax), k = dt / dx;

    // fluxes through the right (axis 0) and lower (axis 1) face of every active cell
    for (const b of act) {
      const x0 = (b % bx) * B, y0 = ((b / bx) | 0) * B, x1 = Math.min(x0 + B, nx), y1 = Math.min(y0 + B, ny);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const i = y * nx + x, hi = h[i];
        if (hi > 0) { // closed walls at the map edge push back with the water's own pressure
          const p = k * 0.5 * G * hi * hi;
          if (x === 0) dqx[i] += p; if (x === nx - 1) dqx[i] -= p;
          if (y === 0) dqy[i] += p; if (y === ny - 1) dqy[i] -= p;
        }
        for (let ax = 0; ax < 2; ax++) {
          if (ax === 0 ? x + 1 >= nx : y + 1 >= ny) continue;
          const j = ax === 0 ? i + 1 : i + nx, hj = h[j];
          if (hi <= 0 && hj <= 0) continue;
          const zi = z[i], zj = z[j], zf = zi > zj ? zi : zj;
          let hl = hi + zi - zf; if (hl < 0) hl = 0;
          let hr = hj + zj - zf; if (hr < 0) hr = 0;
          if (hl === 0 && hr === 0) {
            // both reconstructed depths vanish: only the bed-slope pressure terms remain
            const pi = 0.5 * G * hi * hi, pj = 0.5 * G * hj * hj;
            if (ax === 0) { dqx[i] -= k * pi; dqx[j] += k * pj; } else { dqy[i] -= k * pi; dqy[j] += k * pj; }
            continue;
          }
          const ni = ax === 0 ? hu : hv, ti = ax === 0 ? hv : hu;
          const ul = hi > DRY ? ni[i] / hi : 0, vl = hi > DRY ? ti[i] / hi : 0;
          const ur = hj > DRY ? ni[j] / hj : 0, vr = hj > DRY ? ti[j] / hj : 0;
          const cl = sqrt(G * hl), cr = sqrt(G * hr);
          let sl, sr;
          if (hl === 0) { sl = ur - 2 * cr; sr = ur + cr; }
          else if (hr === 0) { sl = ul - cl; sr = ul + 2 * cl; }
          else { sl = Math.min(ul - cl, ur - cr); sr = Math.max(ul + cl, ur + cr); }
          const ql = hl * ul, qr = hr * ur;
          const ml = ql * ul + 0.5 * G * hl * hl, mr = qr * ur + 0.5 * G * hr * hr;
          let fh, fm;
          if (sl >= 0) { fh = ql; fm = ml; }
          else if (sr <= 0) { fh = qr; fm = mr; }
          else {
            const w = 1 / (sr - sl);
            fh = (sr * ql - sl * qr + sl * sr * (hr - hl)) * w;
            fm = (sr * ml - sl * mr + sl * sr * (qr - ql)) * w;
          }
          const ft = fh > 0 ? fh * vl : fh * vr;
          const pl = 0.5 * G * (hi * hi - hl * hl), pr = 0.5 * G * (hj * hj - hr * hr);
          dh[i] -= k * fh; dh[j] += k * fh;
          if (ax === 0) {
            dqx[i] -= k * (fm + pl); dqx[j] += k * (fm + pr); dqy[i] -= k * ft; dqy[j] += k * ft;
          } else {
            dqy[i] -= k * (fm + pl); dqy[j] += k * (fm + pr); dqx[i] -= k * ft; dqx[j] += k * ft;
          }
        }
      }
    }

    // water entering through the breach
    for (const s of this.sources) {
      const q = s.q(this.t + dt / 2); if (!(q > 0)) continue;
      const add = q * dt / (dx * dx) / s.cells.length;
      for (const i of s.cells) dh[i] += add;
      this.volIn += q * dt;
    }

    // update, friction, bookkeeping
    const t1 = this.t + dt, area = dx * dx, n2 = this.n2, { arrival, hmax, vmax, danger } = this;
    for (const b of act) {
      const x0 = (b % bx) * B, y0 = ((b / bx) | 0) * B, x1 = Math.min(x0 + B, nx), y1 = Math.min(y0 + B, ny);
      for (let y = y0; y < y1; y++) for (let i = y * nx + x0, e = y * nx + x1; i < e; i++) {
        let H = h[i] + dh[i], U = hu[i] + dqx[i], V = hv[i] + dqy[i];
        dh[i] = 0; dqx[i] = 0; dqy[i] = 0;
        if (H < 0) { this.volIn -= H * area; H = 0; } // clipped volume is booked, so the balance stays honest
        if (sink !== null && sink[i]) { this.volOut += H * area; H = 0; U = 0; V = 0; }
        if (H <= DRY) { U = 0; V = 0; }
        else {
          const sp = sqrt(U * U + V * V) / H;
          const f = 1 + dt * G * n2 * sp / (H * Math.cbrt(H));
          U /= f; V /= f;
          if (H > hmax[i]) hmax[i] = H;
          const s2 = sp / f; if (s2 > vmax[i] && H > 0.1) vmax[i] = s2;
          if (H > danger && arrival[i] === Infinity) arrival[i] = t1;
        }
        h[i] = H; hu[i] = U; hv[i] = V;
      }
    }
    this.t = t1; this.steps++; this.cells += act.length * B * B;
    return dt;
  }

  volume() { let s = 0; const { h } = this; for (let i = 0; i < h.length; i++) s += h[i]; return s * this.dx * this.dx; }

  runUntil(t, onStep) { while (this.t < t - 1e-9) { this.step(Math.min(5, t - this.t)); if (onStep) onStep(this); } }
}

export { B as BLOCK, G };
