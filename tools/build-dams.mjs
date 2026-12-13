// node tools/build-dams.mjs <barriers.dbf>   World list of dams from Global Dam Watch v1.0 (CC BY 4.0).
import { readFileSync, writeFileSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
const b = readFileSync(process.argv[2]), n = b.readUInt32LE(4), head = b.readUInt16LE(8), rec = b.readUInt16LE(10), F = {}; let off = 1;
for (let p = 32; b[p] !== 0x0d; p += 32) { const name = b.toString('latin1', p, p + 11).split('\0')[0], len = b[p + 16]; F[name] = [off, len]; off += len; }
const out = [], pts = []; let noH = 0, noV = 0;
for (let i = 0; i < n; i++) {
  const q = head + i * rec, s = (k) => b.toString('utf8', q + F[k][0], q + F[k][0] + F[k][1]).trim(), v = (k) => +s(k);
  const lat = v('LAT_DAM') || v('LAT_RIV'), lon = v('LONG_DAM') || v('LONG_RIV'); if (!lat || !lon || Math.abs(lat) > 80 || lat < -90) continue; if (v('REM_YEAR') > 1000) continue;
  const clean = (t) => t === '-99' ? '' : t, name = clean(s('DAM_NAME')) || clean(s('RES_NAME')), H = v('DAM_HGT_M') > 0 ? Math.round(v('DAM_HGT_M')) : 0, V = v('CAP_MCM') > 0 ? +v('CAP_MCM').toPrecision(4) : 0, Y = v('YEAR_DAM') > 1000 ? v('YEAR_DAM') : 0;
  if (H && V) pts.push([Math.log(H), Math.log(V)]); if (!H) noH++; if (!V) noV++;
  out.push([name, clean(s('RIVER')), clean(s('COUNTRY')), +lat.toFixed(4), +lon.toFixed(4), H, V, Y]);
}
const m = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / m, my = pts.reduce((a, p) => a + p[1], 0) / m, cov = pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0), vx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0), vy = pts.reduce((a, p) => a + (p[1] - my) ** 2, 0);
const fit = { vFromH: [+Math.exp(my - cov / vx * mx).toPrecision(4), +(cov / vx).toFixed(3)], hFromV: [+Math.exp(mx - cov / vy * my).toPrecision(4), +(cov / vy).toFixed(3)], n: m };
const gz = gzipSync(JSON.stringify({ source: 'Global Dam Watch v1.0, CC BY 4.0, doi:10.6084/m9.figshare.25988293', fit, dams: out }), { level: 9 }); writeFileSync('data/dams.json.gz', gz);
const old = out.filter((d) => d[7] && d[7] <= 1976).length, dated = out.filter((d) => d[7]).length;
console.log(out.length, 'dams |', (gz.length / 1e6).toFixed(2), 'MB | no height', noH, '| no volume', noV, '| unnamed', out.filter((d) => !d[0]).length, '| dated', dated, 'of which 50+ years old in 2026', old, '| fit', JSON.stringify(fit), '| countries', new Set(out.map((d) => d[2])).size);
console.log(out.filter((d) => d[2] === 'Azerbaijan')); console.log(out.filter((d) => d[2] === 'Libya'));
