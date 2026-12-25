// Zero-dependency local HTTP server for "小小复盘"
// Includes refresh lock + no-store headers to prevent blank/corrupted reloads

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, '..', 'web');
const UPDATE_SCRIPT = path.join(__dirname, 'update_data.mjs');
const PORT = Number(process.env.PORT || 8765);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

let refreshPromise = null;

function runRefresh() {
  if (!refreshPromise) {
    refreshPromise = new Promise((resolve) => {
      execFile(process.execPath, [UPDATE_SCRIPT], { timeout: 60000 }, (err, stdout, stderr) => {
        refreshPromise = null;
        resolve({ ok: !err, stdout, stderr: err ? String(err) : stderr });
      });
    });
  }
  return refreshPromise;
}

const server = http.createServer(async (req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (req.method === 'POST' && urlPath === '/api/refresh') {
    const result = await runRefresh();
    res.writeHead(result.ok ? 200 : 500, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(result));
    return;
  }

  const safePath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.join(WEB_DIR, safePath);
  if (!fullPath.startsWith(WEB_DIR) || !fs.existsSync(fullPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }
  const ext = path.extname(fullPath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store'
  });
  fs.createReadStream(fullPath).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[小小复盘] 服务已启动: http://127.0.0.1:${PORT}`);
});
