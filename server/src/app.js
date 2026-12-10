// Express-приложение и общие middleware (CORS, разбор JSON/форм).
// Код перенесён из server.js без изменений.


const express = require('express');
const cors = require('cors');
const ncodeBridge = require('./services/ncode-bridge');
const kanbanRouter = require('./routes/ncode-kanban');

const app = express();
app.use(cors({
  origin: 'http://localhost:30000',
  credentials: true
}));
// /ncode-api принимает исходное тело: Kanban обрабатывает Node, остальные маршруты идут в Python Search.
app.use('/ncode-api', (req, res, next) => require('./middleware/workspace-access').authorized(req)
  ? next() : res.status(401).json({detail:'Введите пароль сервиса MBS'}), express.raw({ type: () => true, limit: '100mb' }), kanbanRouter, ncodeBridge.httpMiddleware);
app.use(express.json({ limit: '256mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

module.exports = { app };
