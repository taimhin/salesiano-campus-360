import http from 'node:http';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.CAMPUS_PORT) || 8848;
const url = 'http://127.0.0.1:' + port + '/';
const types = {
  '.json': 'application/json', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
  '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.wasm': 'application/wasm', '.task': 'application/octet-stream',
};
const openBrowser = () => {
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true });
  }
};
const server = http.createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  try {
    let route = decodeURIComponent(new URL(req.url, url).pathname).replace(/^\/+/, '') || 'index.html';
    if (route === 'tour/' || route === 'photos/' || route === 'tutorial/' || route === 'model/') route += 'index.html';
    const file = path.resolve(root, route);
    const type = types[path.extname(file)];
    if (!type || !file.startsWith(root + path.sep)) return res.writeHead(404).end();
    const info = await stat(file);
    if (!info.isFile()) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).on('error', () => res.destroy()).pipe(res);
  } catch {
    res.writeHead(404).end('Not found');
  }
});
server.on('error', error => {
  if (error.code === 'EADDRINUSE') openBrowser();
  else {
    console.error(error.message);
    process.exitCode = 1;
  }
});
server.listen(port, '127.0.0.1', () => {
  console.log(url);
  openBrowser();
});
