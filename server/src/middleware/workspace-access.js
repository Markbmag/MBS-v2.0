const crypto = require('node:crypto');
const http = require('node:http');
const { app } = require('../app');

const sessions = new Map();
const ttl = 8 * 60 * 60 * 1000;
const cookie = 'mbs_workspace';
const password = process.env.MBS_WORKSPACE_PASSWORD || process.env.IMPORT_PASSWORD;
const digest = value => crypto.createHash('sha256').update(value).digest();

function session(req) {
  const match = (req.headers.cookie || '').match(/(?:^|;\s*)mbs_workspace=([a-f0-9]{64})(?:;|$)/);
  return match && match[1];
}

function authorized(req) {
  return password && sessions.get(session(req)) > Date.now();
}

app.get('/api/workspace/session', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ authorized: Boolean(authorized(req)) });
});
app.post('/api/workspace/session', (req, res) => {
  if (!password) return res.status(503).json({ error: 'Пароль сервисов MBS ещё не настроен.' });
  if (!req.is('application/json')) return res.sendStatus(415);
  if (typeof req.body?.password !== 'string' || !crypto.timingSafeEqual(digest(req.body.password), digest(password)))
    return res.status(403).json({ error: 'Неверный пароль' });
  const now = Date.now();
  for (const [key, expires] of sessions) if (expires <= now) sessions.delete(key);
  sessions.delete(session(req));
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, now + ttl);
  res.cookie(cookie, token, { httpOnly: true, sameSite: 'strict', secure: req.secure || process.env.MBS_HTTPS === '1', maxAge: ttl, path: '/' });
  res.sendStatus(204);
});
app.delete('/api/workspace/session', (req, res) => {
  sessions.delete(session(req));
  res.clearCookie(cookie, { path: '/' }).sendStatus(204);
});

app.use(['/api/idms', '/api/kanban', '/api/search-engine'], (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!authorized(req)) return res.status(401).json({ error: 'Введите пароль сервиса MBS.' });
  next();
});

// Only these two API prefixes are forwarded. The worker binds to loopback.
app.use(['/api/kanban', '/api/search-engine'], (req, res) => {
  const headers = { 'x-mbs-service': crypto.createHmac('sha256', password).update('workspace-worker').digest('hex'),
    'accept-language': req.get('accept-language') || 'ru' };
  if (req.get('content-type')) headers['content-type'] = req.get('content-type');
  const upstream = http.request({
    hostname: '127.0.0.1', port: Number(process.env.MBS_WORKSPACE_PORT) || 4081,
    path: req.originalUrl, method: req.method, headers, timeout: 60000,
  }, reply => {
    res.status(reply.statusCode);
    for (const name of ['content-type', 'content-disposition', 'x-content-type-options', 'content-security-policy'])
      if (reply.headers[name]) res.set(name, reply.headers[name]);
    reply.on('error', () => res.destroy());
    reply.pipe(res);
  });
  upstream.on('timeout', () => upstream.destroy());
  upstream.on('error', () => {
    if (!res.headersSent) res.status(503).json({ error: 'Сервис временно недоступен.' });
    else res.destroy();
  });
  res.on('close', () => upstream.destroy());
  if (req.is('application/json')) upstream.end(JSON.stringify(req.body));
  else req.pipe(upstream);
});

exports.authorized = authorized;
