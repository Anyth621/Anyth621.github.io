import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8765;
const UPDATE_SCRIPT = path.join(__dirname, 'Quantitative_Trading', 'material', 'engine', 'update_data.mjs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
};

let refreshPromise = null;
function runRefresh() {
  if (!refreshPromise) {
    refreshPromise = new Promise((resolve) => {
      execFile(process.execPath, [UPDATE_SCRIPT], { cwd: path.join(__dirname, 'Quantitative_Trading'), timeout: 120000 }, (err, stdout, stderr) => {
        refreshPromise = null;
        resolve({ ok: !err, stdout: String(stdout || '').slice(-1200), stderr: String(stderr || (err?.message || '')).slice(-1200) });
      });
    });
  }
  return refreshPromise;
}

const server = http.createServer(async (req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);

  // Handle POST /api/refresh with concurrency lock to prevent race corruption
  if (req.method === 'POST' && urlPath === '/api/refresh') {
    const result = await runRefresh();
    res.writeHead(result.ok ? 200 : 500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(result));
    return;
  }

  let rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const fullPath = path.resolve(__dirname, rel);

  // Prevent directory traversal outside profile root
  if (!fullPath.startsWith(__dirname)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let target = fullPath;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  }

  if (!fs.existsSync(target)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found: ' + urlPath);
    return;
  }

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(target).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Xiaoxiao Profile & Fupan preview server running at http://127.0.0.1:${PORT}/`);
});
