// Minimal PNG reader for 8-bit RGB/RGBA map tiles, so the tools need no packages.
import { inflateSync } from 'node:zlib';
export function readPng(buf) {
  let p = 8, w = 0, h = 0, type = 2; const parts = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), tag = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); p += 12 + len;
    if (tag === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); type = d[9]; if (d[8] !== 8 || (type !== 2 && type !== 6)) throw new Error('unsupported PNG'); }
    else if (tag === 'IDAT') parts.push(d); else if (tag === 'IEND') break;
  }
  const bpp = type === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(parts)), st = w * bpp, out = new Uint8Array(w * h * bpp);
  for (let y = 0, q = 0; y < h; y++) {
    const f = raw[q++];
    for (let i = 0; i < st; i++, q++) {
      const a = i >= bpp ? out[y * st + i - bpp] : 0, b = y ? out[(y - 1) * st + i] : 0, c = y && i >= bpp ? out[(y - 1) * st + i - bpp] : 0;
      let v = raw[q];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const e = a + b - c, pa = Math.abs(e - a), pb = Math.abs(e - b), pc = Math.abs(e - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      out[y * st + i] = v;
    }
  }
  return { w, h, bpp, data: out };
}
