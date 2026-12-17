#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { URL } = require('url');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.buf': 'application/octet-stream',
  '.sog': 'application/octet-stream',
  '.riv': 'application/octet-stream',
};

// Text formats that benefit from transport compression.
const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.json', '.webmanifest', '.svg']);
const MIN_COMPRESS_BYTES = 1024;
const compressedCache = new Map();

function safeResolve(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath.split('\0')[0]);
  } catch (e) {
    return null;
  }
  const normalized = path.posix.normalize('/' + decoded.replace(/\\/g, '/'));
  const filePath = path.join(PUBLIC_DIR, normalized);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) return null;
  return filePath;
}

function pickEncoding(header) {
  const scores = {};
  for (const part of String(header || '').split(',')) {
    const [rawName, ...params] = part.trim().toLowerCase().split(';');
    if (!rawName) continue;
    let q = 1;
    for (const param of params) {
      const m = /^\s*q=([0-9.]+)\s*$/.exec(param);
      if (m) q = Number(m[1]);
    }
    scores[rawName] = Number.isFinite(q) ? q : 0;
  }
  if (scores.br > 0) return 'br';
  if (scores.gzip > 0) return 'gzip';
  if (scores['*'] > 0) return 'gzip';
  return null;
}

function getCompressed(filePath, stat, encoding) {
  const key = `${filePath}:${stat.size}:${stat.mtimeMs}:${encoding}`;
  const cached = compressedCache.get(key);
  if (cached) return cached;
  const input = fs.readFileSync(filePath);
  const output = encoding === 'br'
    ? zlib.brotliCompressSync(input, {
        params: {
          [zlib.constants.BROTLI_PARAM_QUALITY]: 5,
          [zlib.constants.BROTLI_PARAM_SIZE_HINT]: input.length,
        },
      })
    : zlib.gzipSync(input, { level: 6 });
  compressedCache.set(key, output);
  return output;
}

function makeEtag(stat, encoding) {
  return `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}${encoding ? '-' + encoding : ''}"`;
}

function etagMatches(header, etag) {
  if (!header) return false;
  const clean = (value) => value.trim().replace(/^W\//, '');
  const target = clean(etag);
  return String(header).split(',').some((tag) => tag.trim() === '*' || clean(tag) === target);
}

function cacheControlFor(filePath) {
  if (filePath === path.join(PUBLIC_DIR, 'index.html')) return 'no-cache';
  if (filePath.startsWith(path.join(PUBLIC_DIR, '_astro') + path.sep)) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd === '') return null;
  let start;
  let end;
  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start > end || start >= size) {
    return null;
  }
  return { start, end };
}

function sendError(res, code, message) {
  res.writeHead(code, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(message + '\n');
}

function handleFile(req, res, filePath, err, stat) {
  if (err || !stat || !stat.isFile()) return sendError(res, 404, 'Not Found');

  const ext = path.extname(filePath).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const cacheControl = cacheControlFor(filePath);
  const baseHeaders = {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };

  // Byte ranges are served uncompressed so video seeking works in every browser.
  if (req.headers.range) {
    const range = parseRange(req.headers.range, stat.size);
    if (!range) {
      res.writeHead(416, { ...baseHeaders, 'Cache-Control': cacheControl, 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    res.writeHead(206, {
      ...baseHeaders,
      'Cache-Control': cacheControl,
      'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
      'Content-Length': range.end - range.start + 1,
    });
    if (req.method === 'HEAD') return res.end();
    const stream = fs.createReadStream(filePath, range);
    stream.on('error', () => res.destroy());
    return stream.pipe(res);
  }

  const compressible = COMPRESSIBLE.has(ext) && stat.size >= MIN_COMPRESS_BYTES;
  const encoding = compressible ? pickEncoding(req.headers['accept-encoding']) : null;
  const etag = makeEtag(stat, encoding);
  const vary = compressible ? { Vary: 'Accept-Encoding' } : {};

  if (etagMatches(req.headers['if-none-match'], etag)) {
    res.writeHead(304, { ...baseHeaders, 'Cache-Control': cacheControl, ETag: etag, ...vary });
    return res.end();
  }

  const headers = { ...baseHeaders, 'Cache-Control': cacheControl, ETag: etag, ...vary };
  let body = null;
  if (encoding) {
    try {
      body = getCompressed(filePath, stat, encoding);
      headers['Content-Encoding'] = encoding;
      headers['Content-Length'] = body.length;
    } catch (e) {
      body = null;
    }
  }
  if (!body) {
    headers['Content-Length'] = stat.size;
    headers['Accept-Ranges'] = 'bytes';
  }

  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  if (body) return res.end(body);
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendError(res, 405, 'Method Not Allowed');
  }

  let pathname;
  try {
    pathname = new URL(req.url, 'http://localhost').pathname;
  } catch (e) {
    return sendError(res, 400, 'Bad Request');
  }
  if (pathname === '/') pathname = '/index.html';

  const filePath = safeResolve(pathname);
  if (!filePath) return sendError(res, 400, 'Bad Request');

  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isDirectory()) {
      const indexPath = path.join(filePath, 'index.html');
      return fs.stat(indexPath, (e2, s2) => handleFile(req, res, indexPath, e2, s2));
    }
    handleFile(req, res, filePath, err, stat);
  });
});

server.on('error', (err) => {
  console.error('Server error:', err.message);
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`ORYZO AI replica is running at http://localhost:${PORT} (bound to ${HOST})`);
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
