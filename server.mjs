// Static archive transport adapted from the Boise Fire Archive.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gzip as compress } from 'node:zlib';

const root = resolve(dirname(fileURLToPath(import.meta.url)), 'public');
const gzip = promisify(compress);
const assets = new Map(Object.entries({
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/replay.js': ['replay.js', 'text/javascript; charset=utf-8'],
  '/chart.js': ['chart.js', 'text/javascript; charset=utf-8'],
  '/data/snapshot.json': ['data/snapshot.json', 'application/json; charset=utf-8'],
  '/data/gulf.geojson': ['data/gulf.geojson', 'application/geo+json; charset=utf-8'],
  '/vendor/leaflet.css': ['vendor/leaflet.css', 'text/css; charset=utf-8'],
  '/vendor/leaflet.js': ['vendor/leaflet.js', 'text/javascript; charset=utf-8'],
  '/vendor/leaflet.LICENSE.txt': ['vendor/leaflet.LICENSE.txt', 'text/plain; charset=utf-8']
}));
const files = new Map();

function content(url) {
  if (files.has(url)) return files.get(url);
  const [relative, type] = assets.get(url);
  const file = resolve(root, relative);
  if (!file.startsWith(root + sep)) throw Error('Invalid asset path');
  const pending = readFile(file).then(async body => ({
    type, body, compressed: await gzip(body),
    tag: '"' + createHash('sha256').update(body).digest('hex').slice(0, 24) + '"'
  })).catch(err => {
    files.delete(url);
    throw err;
  });
  files.set(url, pending);
  return pending;
}

const archive = JSON.parse((await content('/data/snapshot.json')).body);
await content('/data/gulf.geojson');
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 4231);
createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  try {
    const url = new URL(req.url, 'http://localhost').pathname;
    if (url === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ status: 'ok', from: archive.start, through: archive.end }));
      return;
    }
    if (!assets.has(url)) {
      res.writeHead(404).end('File not found');
      return;
    }
    const data = await content(url);
    const useGzip = /(?:^|,)\s*gzip(?:\s*(?:;|,|$))/.test(req.headers['accept-encoding'] ?? '');
    const etag = useGzip ? 'W/' + data.tag : data.tag;
    const headers = {
      'Content-Type': data.type, ETag: etag, Vary: 'Accept-Encoding',
      'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff'
    };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, headers).end();
      return;
    }
    const body = useGzip ? data.compressed : data.body;
    if (useGzip) headers['Content-Encoding'] = 'gzip';
    res.writeHead(200, { ...headers, 'Content-Length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    console.error(err.message);
    res.writeHead(500).end('Archive unavailable');
  }
}).listen(port, host, () => console.log('Hormuz Maritime Replay · http://' + host + ':' + port));
