// A plain object with typed arrays <-> one binary file (JSON header, then the arrays).
const T = { Int16Array, Uint16Array, Uint8Array, Uint32Array, Int32Array, Float32Array };
export function pack(obj) {
  const head = {}, parts = []; let off = 0;
  for (const [k, v] of Object.entries(obj)) if (ArrayBuffer.isView(v)) { head[k] = { $: v.constructor.name, off, n: v.length }; parts.push([off, v]); off += Math.ceil(v.byteLength / 8) * 8; } else head[k] = v;
  let h = new TextEncoder().encode(JSON.stringify(head)); const base = Math.ceil((4 + h.length) / 8) * 8, out = new Uint8Array(base + off);
  new DataView(out.buffer).setUint32(0, h.length, true); out.set(h, 4); for (const [o, v] of parts) out.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), base + o); return out;
}
export function unpack(buf) {
  const n = new DataView(buf).getUint32(0, true), obj = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), base = Math.ceil((4 + n) / 8) * 8;
  for (const [k, v] of Object.entries(obj)) if (v && v.$) obj[k] = new T[v.$](buf, base + v.off, v.n); return obj;
}
