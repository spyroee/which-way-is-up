// node tools/film.mjs <out dir> [fps] [scenes]   Photographs the running app (npm start) frame by frame with a private
// headless Edge. This is how the demo video was recorded: it is the real page on a fixed clock, not an animation of it.
import { spawn } from 'node:child_process'; import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
const [out, fps = 30, only = 'abcdefgh'] = process.argv.slice(2), port = 9400 + only.charCodeAt(0), dir = join(tmpdir(), 'wwiu-film-' + only); mkdirSync(dir, { recursive: true }); mkdirSync(out, { recursive: true });
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${dir}`, '--no-first-run', '--hide-scrollbars', '--mute-audio', '--use-angle=d3d11', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
try {
  let t; for (let i = 0; i < 80 && !t; i++) { try { t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); } catch { /* starting */ } await new Promise((r) => setTimeout(r, 150)); }
  const ws = new WebSocket(t.webSocketDebuggerUrl), pend = new Map(); let id = 0; await new Promise((r) => ws.onopen = r); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { const [ok, no] = pend.get(m.id); pend.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); } else if (m.method === 'Runtime.exceptionThrown') console.log('page error:', m.params.exceptionDetails.exception?.description); };
  const send = (method, params = {}) => new Promise((ok, no) => { pend.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params })); }), ev = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'page error'); return r.result.value; };
  await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1.5, mobile: false });
  for (const name of only) {
    await send('Page.navigate', { url: 'http://localhost:8137/?film' }); for (let i = 0; i < 100; i++) { await new Promise((r) => setTimeout(r, 120)); if (await ev('!!window.__app?.ready').catch(() => false)) break; }
    await ev(readFileSync(new URL('./film-page.js', import.meta.url), 'utf8') + ';1'); await ev(`film.start('${name}').then(()=>1)`); const n = Math.round(await ev(`film.scenes['${name}']`) * fps), t0 = Date.now();
    for (let i = 0; i < n; i++) { await ev(`film.frame(${1 / fps}).then(()=>1)`); const s = await send('Page.captureScreenshot', { format: 'jpeg', quality: 93, optimizeForSpeed: true }); writeFileSync(join(out, `${name}_${String(i).padStart(4, '0')}.jpg`), Buffer.from(s.data, 'base64')); }
    console.log(`scene ${name}: ${n} frames in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await send('Browser.close').catch(() => {});
} finally { edge.kill(); }
