// Small binary heap of (key, id) pairs on typed arrays. Smallest key first.
export class Heap {
  constructor(cap = 1024) { this.k = new Float64Array(cap); this.v = new Int32Array(cap); this.n = 0; }
  push(key, id) {
    if (this.n === this.k.length) {
      const k = new Float64Array(this.n * 2), v = new Int32Array(this.n * 2); k.set(this.k); v.set(this.v); this.k = k; this.v = v;
    }
    const { k, v } = this; let i = this.n++;
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = id;
  }
  pop() { // returns id, key is left in this.key
    const { k, v } = this, id = v[0]; this.key = k[0];
    const key = k[--this.n], last = v[this.n]; let i = 0; const n = this.n;
    for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= key) break; k[i] = k[c]; v[i] = v[c]; i = c; }
    k[i] = key; v[i] = last; return id;
  }
}
