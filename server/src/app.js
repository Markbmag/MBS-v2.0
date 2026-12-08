// Express-приложение и общие middleware (CORS, разбор JSON/форм).
// Код перенесён из server.js без изменений.


const express = require('express');
const cors = require('cors');
const ncodeBridge = require('./services/ncode-bridge');

const app = express();
app.use(cors({
  origin: 'http://localhost:30000',
  credentials: true
}));
// Ncode API проходит через IPC в Python и должен получить исходное тело запроса.
app.use('/ncode-api', express.raw({ type: () => true, limit: '100mb' }), ncodeBridge.httpMiddleware);
app.use(express.json({ limit: '256mb' }));
app.use(express.urlencoded({ limit: '100mb', extended: true }));

module.exports = { app };
