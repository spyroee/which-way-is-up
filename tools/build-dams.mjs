// node tools/build-dams.mjs <dams.csv>   World list of dams with a known height, from Wikidata (CC0).
import { readFileSync, writeFileSync } from 'node:fs';
const rows = readFileSync(process.argv[2], 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
const out = [], seen = new Set(), pts = [];
for (const [id, name, c, h, v, cc] of rows) {
  const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(c || ''), H = +h, V = +v || 0; if (!m || !name || !(H >= 8 && H <= 340) || /^Q\d+$/.test(name)) continue;
  const lon = +(+m[1]).toFixed(4), lat = +(+m[2]).toFixed(4), key = lat + ',' + lon; if (Math.abs(lat) > 75 || seen.has(key)) continue; seen.add(key);
  const vol = V >= 1e4 && V < 3e11 ? Math.round(V / 1e4) / 100 : 0; if (vol) pts.push([Math.log(H), Math.log(vol)]);
  out.push([name, lat, lon, Math.round(H), vol, cc || '']);
}
const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
const b = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0), a = Math.exp(my - b * mx);
const sd = Math.sqrt(pts.reduce((s, p) => s + (p[1] - Math.log(a) - b * p[0]) ** 2, 0) / n);
out.sort((p, q) => q[3] - p[3]); writeFileSync('data/dams.json', JSON.stringify({ source: 'Wikidata, CC0, fetched 2026-12-13', fit: { a: +a.toPrecision(4), b: +b.toFixed(3), spread: +Math.exp(sd).toFixed(1), n }, dams: out }));
console.log(out.length, 'dams,', n, 'with volume; V[Mm3] =', a.toPrecision(3), '* H^', b.toFixed(2), ' typical error factor', Math.exp(sd).toFixed(1));
console.log('AZ:', out.filter((d) => d[5] === 'AZ')); console.log('LY:', out.filter((d) => d[5] === 'LY'));
const byC = {}; out.forEach((d) => byC[d[5]] = (byC[d[5]] || 0) + 1); console.log(Object.entries(byC).sort((p, q) => q[1] - p[1]).slice(0, 24).map((e) => e.join(':')).join(' '), '| countries', Object.keys(byC).length);
