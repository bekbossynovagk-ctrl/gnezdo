'use strict';
// «Гнездо» — семейный сайт. Запуск: node server/server.js
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { get, backup } = require('./db');
const { routes, HttpError } = require('./api');
const A = require('./auth');
const L = require('./logic');

if (!get('SELECT id FROM users LIMIT 1')) require('./seed').seed();

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const SECURE = process.env.COOKIE_SECURE === '1'; // включите за HTTPS-прокси
const PUBLIC = path.join(__dirname, '..', 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function parseCookies(h) {
  const o = {};
  for (const part of String(h || '').split(';')) { const i = part.indexOf('='); if (i > 0) o[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return o;
}
function readBody(req, limit = 9 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new HttpError(413, 'Слишком большой запрос')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch { reject(new HttpError(400, 'Неверный JSON')); } });
    req.on('error', reject);
  });
}
function send(req, res, status, body, headers = {}) {
  let data = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  const h = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'DENY', ...headers };
  if (!h['Content-Type']) h['Content-Type'] = 'application/json; charset=utf-8';
  if (data.length > 1024 && /json|text|javascript|svg/.test(h['Content-Type']) && /gzip/.test(req.headers['accept-encoding'] || '')) {
    data = zlib.gzipSync(data); h['Content-Encoding'] = 'gzip'; h['Vary'] = 'Accept-Encoding';
  }
  res.writeHead(status, h); res.end(data);
}

function serveStatic(req, res, pathname) {
  let file = path.normalize(path.join(PUBLIC, decodeURIComponent(pathname)));
  if (!file.startsWith(PUBLIC)) return send(req, res, 403, 'Forbidden', { 'Content-Type': 'text/plain' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(PUBLIC, 'index.html');
  const ext = path.extname(file);
  const cache = ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300';
  send(req, res, 200, fs.readFileSync(file), { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://local');
  const pathname = url.pathname;
  if (!pathname.startsWith('/api/')) return serveStatic(req, res, pathname);
  try {
    const r = routes.find(x => x.method === req.method && x.re.test(pathname));
    if (!r) throw new HttpError(404, 'Нет такого адреса API');
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies.sid;
    const user = A.userFromToken(token);
    if (!r.public && !user) throw new HttpError(401, 'Нужно войти');
    // Защита от CSRF: изменяющие запросы только с нашего же сайта
    if (req.method !== 'GET' && req.headers['x-gnezdo'] !== '1') throw new HttpError(403, 'Запрос отклонён');
    const m = pathname.match(r.re);
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const body = req.method === 'GET' ? {} : await readBody(req);
    let rawSent = false, cookie = null;
    const ctx = {
      req, user, token, params, body, query: Object.fromEntries(url.searchParams), ip: req.socket.remoteAddress,
      setCookie: (val, maxAgeDays = A.SESSION_DAYS) => { cookie = `sid=${val}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.round(maxAgeDays * 86400)}${SECURE ? '; Secure' : ''}`; },
      raw: (status, headers, buf) => { rawSent = true; send(req, res, status, buf, headers); },
    };
    const result = await r.handler(ctx);
    if (!rawSent) send(req, res, 200, result ?? { ok: true }, { 'Cache-Control': 'no-store', ...(cookie ? { 'Set-Cookie': cookie } : {}) });
  } catch (e) {
    const status = e.status || 500;
    if (status === 500) console.error(e);
    send(req, res, status, { error: status === 500 ? 'Ошибка сервера' : e.message });
  }
});

// Фоновые задачи: уведомления каждую минуту, оплаты и бэкап — раз в час/сутки.
function tick() { try { L.runNotifications(); } catch (e) { console.error('[notify]', e); } }
function hourly() { try { L.syncAllPayments(); backup(); } catch (e) { console.error('[hourly]', e); } }
hourly(); tick();
setInterval(tick, 60 * 1000).unref();
setInterval(hourly, 60 * 60 * 1000).unref();

server.listen(PORT, HOST, () => console.log(`Гнездо работает: http://localhost:${PORT}`));
