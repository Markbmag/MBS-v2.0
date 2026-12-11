require('tsx/cjs');
// Express-приложение и общие middleware (CORS, разбор JSON/форм).
// Код перенесён из server.js без изменений.


const express = require('express');
const cors = require('cors');
const ncodeBridge = require('./services/ncode-bridge');
const kanbanRouter = require('./routes/ncode-kanban.cts');

const app = express();
app.use(cors({
  origin: 'http://localhost:30000',
  credentials: true
}));
// Native workspace routes and the BI bridge share the authenticated request body.
app.use('/ncode-api', (req, res, next) => require('./middleware/workspace-access').authorized(req)
  ? next() : res.status(401).json({detail:'Введите пароль сервиса MBS'}),
(req, res, next) => {
  const size = Number(req.headers['content-length'] || 0);
  const isFile = /^\/api\/kanban\/cards\/\d+\/attachments$/.test(req.path);
  const isThumb = /^\/api\/kanban\/attachments\/\d+\/thumb$/.test(req.path);
  const configuredFileMb = Number(process.env.NCODE_KANBAN_MAX_UPLOAD_MB);
  const maxFileMb = Number.isFinite(configuredFileMb) ? Math.max(1, configuredFileMb) : 15;
  const limit = isFile ? maxFileMb * 1024 * 1024 : isThumb ? 2 * 1024 * 1024 : 100 * 1024 * 1024;
  if (size > limit) return res.status(413).json({detail:isFile ? 'The file is larger than 15 MB' : isThumb ? 'The preview is too large' : 'Request body is too large'});
  next();
},
express.raw({ type: () => true, limit: '100mb' }), kanbanRouter, require('./routes/workspace-search.cts').router, ncodeBridge.httpMiddleware);
app.use(express.json({ limit: '256mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

module.exports = { app };
