#!/usr/bin/env node
/* ============================================================================
 * astasurf — tools/serve.mjs
 * Servidor estático zero-dependência para dev + preview:
 *  - serve a raiz do repo ( /  ->  /public/ );
 *  - Content-Encoding: br automático quando existir sidecar <arquivo>.br
 *    (mesmo mecanismo que o service worker usa em produção — o binário em
 *    disco nunca é alterado, só a transporte);
 *  - Cache-Control immutable para /build/ (o build nunca muda; hashes no
 *    manifest garantem integridade);
 *  - ETag/304, HEAD, bind 0.0.0.0.
 *
 * Uso: node tools/serve.mjs [porta]   (default 8080)
 * ==========================================================================*/
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = parseInt(process.argv[2] || process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.unityweb': 'application/octet-stream',
  '.br': 'application/octet-stream',
  '.gz': 'application/octet-stream',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.md': 'text/plain; charset=utf-8',
  '.map': 'application/json'
};

function mimeOf(p) { return MIME[path.extname(p).toLowerCase()] || 'application/octet-stream'; }

function send(res, code, headers, body) {
  res.writeHead(code, headers);
  if (body) res.end(body); else res.end();
}

async function handle(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { return send(res, 400, { 'Content-Type': 'text/plain' }, 'bad request'); }

  if (urlPath === '/' ) {
    return send(res, 302, { Location: '/public/' });
  }

  const filePath = path.join(ROOT, urlPath);
  if (!filePath.startsWith(ROOT)) {
    return send(res, 403, { 'Content-Type': 'text/plain' }, 'forbidden');
  }

  let stat;
  try { stat = await fsp.stat(filePath); }
  catch {
    return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, '404 — não encontrado: ' + urlPath);
  }
  if (stat.isDirectory()) {
    const idx = path.join(filePath, 'index.html');
    if (fs.existsSync(idx)) {
      const s = await fsp.stat(idx);
      return serveFile(req, res, idx, s);
    }
    return send(res, 403, { 'Content-Type': 'text/plain' }, 'directory listing disabled');
  }
  return serveFile(req, res, filePath, stat);
}

async function serveFile(req, res, filePath, stat) {
  const ext = path.extname(filePath).toLowerCase();
  const isBuild = filePath.includes(path.sep + 'build' + path.sep) && filePath.includes('public');
  const cacheControl = isBuild
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';
  const etag = `"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;

  if (req.headers['if-none-match'] === etag) {
    return send(res, 304, { ETag: etag, 'Cache-Control': cacheControl });
  }

  const accept = req.headers['accept-encoding'] || '';
  const brPath = filePath + '.br';
  const useBr = accept.includes('br') && (ext === '.unityweb' || ext === '.js' || ext === '.wasm' || ext === '.css' || ext === '.json') && fs.existsSync(brPath);

  const headers = {
    'Content-Type': mimeOf(filePath),
    'Cache-Control': cacheControl,
    ETag: etag,
    'Access-Control-Allow-Origin': '*',
    'Vary': 'Accept-Encoding'
  };

  if (req.method === 'HEAD') {
    headers['Content-Length'] = useBr ? (await fsp.stat(brPath)).size : stat.size;
    if (useBr) { headers['Content-Encoding'] = 'br'; headers['X-astasurf-encoding'] = 'br'; }
    return send(res, 200, headers, null);
  }

  if (useBr) {
    headers['Content-Encoding'] = 'br';
    const brStat = await fsp.stat(brPath);
    headers['Content-Length'] = brStat.size;
    headers['X-astasurf-encoding'] = 'br';
    const stream = fs.createReadStream(brPath);
    res.writeHead(200, headers);
    stream.pipe(res);
    return;
  }

  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error('[serve]', e);
    if (!res.headersSent) send(res, 500, { 'Content-Type': 'text/plain' }, 'internal error');
    else res.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`astasurf serve: http://${HOST}:${PORT}/  (app em /public/)`);
  console.log(`raiz: ${ROOT}`);
});