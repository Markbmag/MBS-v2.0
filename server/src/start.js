// Запуск: проверка БД и старт HTTP-сервера.
// Код перенесён из server.js без изменений.

const http = require('http');
const { WebSocketServer } = require('ws');
const { app } = require('./app');
const ncodeBridge = require('./services/ncode-bridge');
const { handleKanbanWebSocket } = require('./services/kanban-node-ws');
const { checkHunterwaDatabaseConnection, checkBmsDatabaseConnection, checkDatabaseConnection, checkLesDatabaseConnection, checkNotesDatabaseConnection } = require('./db');

const PORT = 40000;

async function startServer() {
  console.log('--- Проверка подключений к БД ---');
  
  const dbOk = await checkDatabaseConnection();
  const lesOk = await checkLesDatabaseConnection();
  
  // Проверка BMS (выведет лог "✅ БД BMS (launch_db): Подключение успешно!")
  const bmsOk = await checkBmsDatabaseConnection(); 
  const notesOk = await checkNotesDatabaseConnection();
  if (process.env.HUNTERWA_HOST) await checkHunterwaDatabaseConnection();

  // Если основная БД или LES недоступны — останавливаем сервер (как было)
  if (!dbOk || !lesOk) {
    console.log('Сервер НЕ запущен — основная БД или LES недоступны.');
    process.exit(1);
  }

  // Если хотите, чтобы сервер не стартовал без BMS, добавьте || !bmsOk в условие выше.
  if (!bmsOk) {
    console.log('⚠️  Внимание: БД BMS недоступна. Функции, зависящие от BMS, будут выдавать ошибку.');
  }

  if (!notesOk) {
    console.log('⚠️  БД заметок недоступна. Сервер стартует в деградированном режиме.');
    console.log('    Snapshot DRR, метки/фото смен и справочники включатся автоматически при восстановлении связи.');
  }

  // Python Search запускается через stdin/stdout IPC, без отдельного TCP-порта.
  let stopping = false;
  async function watchNcode() {
    try { await ncodeBridge.start(); }
    catch (error) { console.error('[MBS Ncode]', error.message); }
    if (!stopping) setTimeout(watchNcode, 30000).unref();
  }
  const server = http.createServer(app);
  const ncodeSockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: false });
  server.on('upgrade', (req, socket, head) => {
    let pathname = '/';
    try { pathname = new URL(req.url, 'http://localhost').pathname; } catch (_) {}
    if (!require('./middleware/workspace-access').authorized(req) || !pathname.startsWith('/ncode-api/ws/')) {
      socket.destroy();
      return;
    }
    ncodeSockets.handleUpgrade(req, socket, head, (ws) => {
      if (/^\/ncode-api\/ws\/kanban\/\d+$/.test(pathname)) handleKanbanWebSocket(req, ws);
      else ncodeBridge.handleWebSocket(req, ws);
    });
  });
  process.once('exit', ncodeBridge.stop);
  for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => {
    stopping = true;
    ncodeBridge.stop();
    process.exit(0);
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    console.log('Kanban REST/WebSocket run in Node; Search uses Python IPC on the same MBS listener (no extra ports).');
  });

  // Do not delay the MBS/Node listener while Python Search initializes or fails to start.
  if (process.env.MBS_NCODE_AUTOSTART !== '0') setImmediate(watchNcode);
}

startServer();
