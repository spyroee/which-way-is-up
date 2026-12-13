// Buildings and place names from OpenStreetMap's own vector tiles (Shortbread schema), read without a library.
// A tile is a protobuf message: tile > layers > features, and each shape is a list of small steps.
const text = new TextDecoder(), SERVER = 'https://vector.openstreetmap.org/shortbread_v1', INF = Infinity;

function* fields(b) { // [field number, number or bytes]
  let i = 0; const num = () => { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; };
  while (i < b.length) {
    const k = num(), kind = k % 8, f = Math.floor(k / 8);
    if (kind === 0) yield [f, num()]; else if (kind === 2) { const n = num(); yield [f, b.subarray(i, i += n)]; } else if (kind === 5) i += 4; else if (kind === 1) i += 8; else return;
  }
}
const numbers = (b) => { const o = []; for (let i = 0; i < b.length;) { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c > 127); o.push(v); } return o; };
function shape(g) { // steps to rings of [x, y]
  const out = []; let x = 0, y = 0; const step = (n) => n % 2 ? -(n + 1) / 2 : n / 2;
  for (let i = 0; i < g.length;) { const c = g[i] & 7, n = g[i++] >>> 3; if (c === 7) continue; for (let k = 0; k < n; k++) { x += step(g[i++]); y += step(g[i++]); if (c === 1) out.push([]); out[out.length - 1].push([x, y]); } }
  return out;
}
export function readTile(buf, wanted) { // { layer name: { size, items: [{ tags, rings }] } }
  const out = {};
  for (const [f, layer] of fields(new Uint8Array(buf))) {
    if (f !== 3) continue; let name = '', size = 4096; const items = [], keys = [], values = [];
    for (const [g, v] of fields(layer)) { if (g === 1) name = text.decode(v); else if (g === 2) items.push(v); else if (g === 3) keys.push(text.decode(v)); else if (g === 4) { let s = ''; for (const [h, u] of fields(v)) if (h === 1) s = text.decode(u); values.push(s); } else if (g === 5) size = v; }
    if (!wanted.includes(name)) continue;
    out[name] = { size, items: items.map((q) => { const tags = {}; let rings = []; for (const [g, v] of fields(q)) { if (g === 2) { const n = numbers(v); for (let i = 0; i < n.length; i += 2) tags[keys[n[i]]] = values[n[i + 1]]; } else if (g === 4) rings = shape(numbers(v)); } return { tags, rings }; }) };
  }
  return out;
}
const area = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return a; }; // above 0: a building, below 0: its courtyard

const RANK = ['city', 'town', 'suburb', 'village', 'neighbourhood', 'hamlet'];
// s: { nx, ny, wx, wy, zoom, arrival }. Loads the tiles the water touches and their neighbours, earliest water first.
export async function homesAndPlaces(s, { most = 140, get = (u) => fetch(u, { signal: AbortSignal.timeout(15000) }) } = {}) {
  const { nx, ny, wx, wy, zoom, arrival } = s, at = (z) => 2 ** (z - zoom) / 256, wet = new Map(); let x0 = nx, x1 = 0, y0 = ny, y1 = 0;
  for (let i = 0; i < arrival.length; i++) { if (arrival[i] === INF) continue; const x = i % nx, y = (i / nx) | 0, k = Math.floor((wx + x) * at(14)) + '/' + Math.floor((wy + y) * at(14)); if (!(wet.get(k) <= arrival[i])) wet.set(k, arrival[i]); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (!wet.size) return { homes: new Uint16Array(0), places: [], tiles: 0, left: 0 };
  const want = new Map(wet); for (const [k, t] of wet) { const [X, Y] = k.split('/').map(Number); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = X + i + '/' + (Y + j); if (!want.has(q)) want.set(q, 1e8 + t); } }
  const list = [...want].sort((a, b) => a[1] - b[1]).map(([k]) => k), jobs = list.slice(0, most).map((k) => ['buildings', 14, ...k.split('/').map(Number)]);
  let z = 11; const span = (v) => [x0, x1 + 1].map((x) => Math.floor((wx + x) * at(v))).concat([y0, y1 + 1].map((y) => Math.floor((wy + y) * at(v)))); while (z > 6) { const [a, b, c, d] = span(z); if ((b - a + 1) * (d - c + 1) <= 9) break; z--; }
  { const [a, b, c, d] = span(z); for (let Y = c; Y <= d; Y++) for (let X = a; X <= b; X++) jobs.unshift(['place_labels', z, X, Y]); }
  const homes = [], places = []; let bad = 0, next = 0;
  await Promise.all(Array.from({ length: 10 }, async () => { while (next < jobs.length) { const [what, Z, X, Y] = jobs[next++]; let layer;
    try { const r = await get(`${SERVER}/${Z}/${X}/${Y}.mvt`); if (!r.ok) throw 0; layer = readTile(await r.arrayBuffer(), [what])[what]; } catch { bad++; continue; } if (!layer) continue;
    const cell = (x, y) => [(X + x / layer.size) / at(Z) - wx, (Y + y / layer.size) / at(Z) - wy], inside = (x, y) => x >= 0 && y >= 0 && x < nx && y < ny;
    if (what === 'buildings') for (const { rings } of layer.items) for (const r of rings) { if (r.length < 3 || area(r) <= 0) continue; let a = INF, b = -INF, c = INF, d = -INF; for (const [x, y] of r) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, y); d = Math.max(d, y); } const mx = (a + b) / 2, my = (c + d) / 2; if (mx < 0 || my < 0 || mx >= layer.size || my >= layer.size) continue; const [x, y] = cell(mx, my); if (inside(x, y)) homes.push(Math.min(65535, Math.round(x * 64)), Math.min(65535, Math.round(y * 64))); }
    else for (const { tags, rings } of layer.items) { const [x, y] = cell(...rings[0][0]), k = /capital|city/.test(tags.kind) ? 'city' : tags.kind; if (tags.name && RANK.includes(k) && inside(x, y)) places.push({ n: tags.name, en: tags.name_en || '', k, x, y }); }
  } }));
  if (bad > jobs.length / 2) throw new Error('map tiles are not answering'); places.sort((a, b) => RANK.indexOf(a.k) - RANK.indexOf(b.k));
  return { homes: Uint16Array.from(homes), places, tiles: jobs.length - bad, left: Math.max(0, wet.size - most) };
}
