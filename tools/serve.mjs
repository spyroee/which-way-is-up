// npm start   Tiny static server for local use.
import { createServer } from 'node:http'; import { readFile } from 'node:fs/promises'; import { join, normalize, extname } from 'node:path'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), port = +process.env.PORT || 8137, M = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.gz': 'application/octet-stream', '.png': 'image/png', '.md': 'text/plain; charset=utf-8' };
const handle = async (q, r) => { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^([\\/]|\.\.)+/, '') || 'index.html'; try { const b = await readFile(join(root, p)); r.writeHead(200, { 'content-type': M[extname(p)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(b); } catch { r.writeHead(404); r.end('not found'); } };
// this computer only, on both loopback addresses
createServer(handle).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`)); createServer(handle).on('error', () => {}).listen(port, '::1');
