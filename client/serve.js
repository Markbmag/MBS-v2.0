// Рабочий запуск клиента: раздаёт собранные страницы (client/dist) и передаёт запросы
// /api на сервер. Заменяет «npm run dev» (сервер разработки Vite) для постоянной работы:
// страницы открываются быстрее и не зависят от сервера разработки.
//
//
// Фиксированная схема MBS: frontend на 30000, backend API на 40000.
// Внешних пакетов не требует.

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const PORT = 30000;
const API = new URL('http://127.0.0.1:40000');
const DIST = path.join(__dirname, 'dist');
const NCODE_DIST = path.resolve(__dirname, '..', 'services', 'ncode', 'frontend', 'dist');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.ico': 'image/x-icon', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.map']);
const gzCache = new Map(); // путь -> { mtimeMs, buf }

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error(`[client] Нет собранных страниц в ${DIST}. Сначала запустите клиент MBS командой npm run dev в каталоге client`);
  process.exit(1);
}

function sendFile(req, res, file) {
  const ext = path.extname(file).toLowerCase();
  const stat = fs.statSync(file);
  const headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream' };
  // Файлы в assets/ имеют хэш в имени и не меняются — их можно кэшировать надолго.
  // index.html всегда проверяется заново, чтобы ТВ получали новую версию после обновления.
  headers['Cache-Control'] = (file.startsWith(path.join(DIST, 'assets') + path.sep) || file.startsWith(path.join(NCODE_DIST, 'assets') + path.sep)) ? 'public, max-age=31536000, immutable' : 'no-cache';
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    let c = gzCache.get(file);
    if (!c || c.mtimeMs !== stat.mtimeMs) { c = { mtimeMs: stat.mtimeMs, buf: zlib.gzipSync(fs.readFileSync(file)) }; gzCache.set(file, c); }
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': c.buf.length, Vary: 'Accept-Encoding' });
    return res.end(req.method === 'HEAD' ? undefined : c.buf);
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

function proxyNcodeApi(req, res) {
  const remote = req.socket.remoteAddress || '';
  const publicHost = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:30000';
  const publicPort = String(publicHost).match(/:(\d+)$/);
  const headers = {
    ...req.headers,
    host: API.host,
    'x-forwarded-host': publicHost,
    'x-forwarded-proto': req.headers['x-forwarded-proto'] || (req.socket.encrypted ? 'https' : 'http'),
    'x-forwarded-port': req.headers['x-forwarded-port'] || (publicPort ? publicPort[1] : '30000'),
  };
  headers['x-forwarded-for'] = req.headers['x-forwarded-for'] ? `${req.headers['x-forwarded-for']},${remote}` : remote;
  const upstream = http.request({
    hostname: API.hostname,
    port: API.port || 80,
    method: req.method,
    path: req.url,
    headers,
  }, (up) => {
    res.writeHead(up.statusCode, up.headers);
    up.pipe(res);
  });
  upstream.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ detail: 'MBS Search API недоступен', error: err.code || err.message }));
    } else res.destroy();
  });
  req.pipe(upstream);
}

function proxyApi(req, res) {
  const remote = req.socket.remoteAddress || '';
  const headers = { ...req.headers, host: API.host };
  // Сервер ограничивает попытки ввода пароля по компьютеру — передаём его адрес.
  headers['x-forwarded-for'] = req.headers['x-forwarded-for'] ? `${req.headers['x-forwarded-for']},${remote}` : remote;
  const upstream = http.request({ hostname: API.hostname, port: API.port || 80, method: req.method, path: req.url, headers }, (up) => {
    res.writeHead(up.statusCode, up.headers);
    up.pipe(res);
  });
  upstream.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Сервер API недоступен', detail: err.code || err.message }));
    } else res.destroy();
  });
  req.pipe(upstream);
}

const server = http.createServer((req, res) => {
  try {
    if (req.url.startsWith('/ncode-api/') || req.url === '/ncode-api') return proxyNcodeApi(req, res);
    if (req.url.startsWith('/api/') || req.url === '/api') return proxyApi(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
    const urlPath = decodeURIComponent(req.url.split('?')[0]);
    if (urlPath === '/ncode/start' || urlPath === '/ncode/start/') { res.writeHead(302, { Location: '/services' }); return res.end(); }
    if (urlPath === '/ncode/kanban' || urlPath.startsWith('/ncode/kanban/')) { res.writeHead(302, { Location: urlPath.slice('/ncode'.length) }); return res.end(); }
    if (urlPath === '/ncode/search' || urlPath.startsWith('/ncode/search/')) { res.writeHead(302, { Location: '/search-engine' }); return res.end(); }
    if (urlPath === '/ncode' || urlPath === '/ncode/') { res.writeHead(302, { Location: '/search-engine' }); return res.end(); }
    if (urlPath.startsWith('/ncode/')) {
      const ncodePath = urlPath.slice('/ncode'.length);
      const ncodeFile = path.resolve(NCODE_DIST, `.${ncodePath}`);
      if (ncodeFile.startsWith(NCODE_DIST + path.sep) && fs.existsSync(ncodeFile) && fs.statSync(ncodeFile).isFile()) return sendFile(req, res, ncodeFile);
      if (ncodePath.startsWith('/assets/')) { res.writeHead(404); return res.end(); }
      const ncodeIndex = path.join(NCODE_DIST, 'index.html');
      if (fs.existsSync(ncodeIndex)) return sendFile(req, res, ncodeIndex);
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('MBS Search frontend is not built. Start the MBS client with npm run dev in the client folder.');
    }
    const appRoute = /^\/(?:kanban(?:\/.*)?|search-engine|search|browse|library(?:\/.*)?|questions(?:\/.*)?|sql|combine|datasets|xray|dashboards(?:\/.*)?|subscriptions|glossary|search-admin(?:\/.*)?)$/;
    if (appRoute.test(urlPath)) {
      const ncodeIndex = path.join(NCODE_DIST, 'index.html');
      if (fs.existsSync(ncodeIndex)) return sendFile(req, res, ncodeIndex);
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('MBS Search frontend is not built. Start the MBS client with npm run dev in the client folder.');
    }
    const file = path.resolve(DIST, `.${urlPath}`);
    if (file.startsWith(DIST + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile()) return sendFile(req, res, file);
    if (urlPath.startsWith('/assets/')) { res.writeHead(404); return res.end(); } // нет такого файла (старая версия) — не подменять страницей
    return sendFile(req, res, path.join(DIST, 'index.html')); // адреса страниц (/drr-cp7-dashboard и т.д.)
  } catch (err) {
    console.error('[client] Ошибка запроса', req.url, err.message);
    if (!res.headersSent) { res.writeHead(500); res.end(); }
  }
});

server.on('upgrade', (req, socket, head) => {
  if (!req.url.startsWith('/ncode-api/ws/')) { socket.destroy(); return; }
  const remote = socket.remoteAddress || '';
  const headers = {
    ...req.headers,
    host: API.host,
    'x-forwarded-host': req.headers['x-forwarded-host'] || req.headers.host || 'localhost:30000',
    'x-forwarded-proto': req.headers['x-forwarded-proto'] || (socket.encrypted ? 'https' : 'http'),
    'x-forwarded-port': req.headers['x-forwarded-port'] || ((String(req.headers.host || '').match(/:(\d+)$/) || [])[1] || '30000'),
    'x-forwarded-for': req.headers['x-forwarded-for'] ? `${req.headers['x-forwarded-for']},${remote}` : remote,
  };
  const upstream = http.request({
    hostname: API.hostname,
    port: API.port || 80,
    method: 'GET',
    path: req.url,
    headers,
  });
  upstream.on('upgrade', (response, upstreamSocket, upstreamHead) => {
    const status = `HTTP/${response.httpVersion} ${response.statusCode} ${response.statusMessage}\r\n`;
    const responseHeaders = response.rawHeaders.reduce(
      (out, value, index, all) => index % 2 === 0 ? out + `${value}: ${all[index + 1]}\r\n` : out,
      '',
    );
    socket.write(status + responseHeaders + '\r\n');
    if (upstreamHead.length) socket.write(upstreamHead);
    if (head.length) upstreamSocket.write(head);
    upstreamSocket.pipe(socket).pipe(upstreamSocket);
  });
  upstream.on('response', () => socket.destroy());
  upstream.on('error', () => socket.destroy());
  upstream.end();
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[client] Страницы: http://0.0.0.0:${PORT}  (MBS API: ${API.origin})`);
});
