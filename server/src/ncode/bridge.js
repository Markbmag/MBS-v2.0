'use strict';

// Ncode ASGI <-> Node IPC bridge. Ncode never opens a TCP port: HTTP and
// WebSocket traffic enters through the existing MBS listener on :40000.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { WebSocketServer, WebSocket } = require('ws');

const ROOT = path.resolve(__dirname, '../../..');
const BACKEND = process.env.NCODE_BACKEND_DIR || path.join(ROOT, 'services', 'ncode', 'backend');
const WORKER = path.join(__dirname, '../../ncode/worker.py');
const PYTHON = process.env.NCODE_PYTHON || (process.platform === 'win32'
  ? path.join(ROOT, 'services', 'ncode', '.venv', 'Scripts', 'python.exe')
  : path.join(ROOT, 'services', 'ncode', '.venv', 'bin', 'python'));

let child;
let readyPromise;
let readyResolve;
let readyReject;
let stdoutBuffer = '';
const httpPending = new Map();
const wsPending = new Map();

function write(message) {
  if (!child || child.killed || !child.stdin.writable) throw new Error('Ncode worker is not running');
  child.stdin.write(JSON.stringify(message) + '\n');
}

function decodePairs(pairs = []) {
  return pairs.map(([key, value]) => [
    Buffer.from(key, 'base64').toString('latin1'),
    Buffer.from(value, 'base64').toString('latin1'),
  ]);
}

function onWorkerMessage(message) {
  if (message.type === 'ready') {
    if (readyResolve) readyResolve();
    return;
  }
  if (message.type.startsWith('http.')) {
    const pending = httpPending.get(message.id);
    if (!pending) return;
    if (message.type === 'http.start') {
      const headers = {};
      for (const [key, value] of decodePairs(message.headers)) {
        const name = key.toLowerCase();
        if (name === 'transfer-encoding' || name === 'connection') continue;
        if (name === 'set-cookie') headers[name] = [...(headers[name] || []), value];
        else headers[name] = headers[name] ? `${headers[name]}, ${value}` : value;
      }
      pending.res.writeHead(message.status, headers);
    } else if (message.type === 'http.body') {
      const chunk = Buffer.from(message.body || '', 'base64');
      if (chunk.length) pending.res.write(chunk);
      if (!message.more) {
        pending.res.end();
        httpPending.delete(message.id);
      }
    }
    return;
  }
  if (message.type.startsWith('ws.')) {
    const pending = wsPending.get(message.id);
    if (!pending) return;
    if (message.type === 'ws.send') {
      if (pending.socket.readyState === WebSocket.OPEN) {
        const payload = message.bytes !== undefined
          ? Buffer.from(message.bytes, 'base64')
          : message.text ?? '';
        pending.socket.send(payload);
      }
    } else if (message.type === 'ws.close') {
      if (pending.socket.readyState === WebSocket.OPEN || pending.socket.readyState === WebSocket.CONNECTING) {
        pending.socket.close(message.code || 1000, String(message.reason || '').slice(0, 120));
      }
      wsPending.delete(message.id);
    } else if (message.type === 'ws.reject') {
      pending.socket.close(1008, 'Ncode rejected connection');
      wsPending.delete(message.id);
    }
  }
}

function startWorker() {
  if (readyPromise) return readyPromise;
  if (!fs.existsSync(WORKER)) return Promise.reject(new Error(`Ncode IPC worker not found: ${WORKER}`));
  if (!fs.existsSync(PYTHON)) return Promise.reject(new Error(`Ncode Python environment not found: ${PYTHON}`));

  stdoutBuffer = '';
  readyPromise = new Promise((resolve, reject) => {
    readyResolve = resolve;
    readyReject = reject;
    child = spawn(PYTHON, [WORKER], {
      cwd: BACKEND,
      env: { ...process.env, PYTHONPATH: BACKEND, PYTHONIOENCODING: 'utf-8' },
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      const error = new Error('Ncode worker startup timed out after 60 seconds');
      reject(error);
      if (child && !child.killed) child.kill();
    }, 60000);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdoutBuffer += chunk;
      let newline;
      while ((newline = stdoutBuffer.indexOf('\n')) >= 0) {
        const line = stdoutBuffer.slice(0, newline);
        stdoutBuffer = stdoutBuffer.slice(newline + 1);
        if (!line.trim()) continue;
        try { onWorkerMessage(JSON.parse(line)); }
        catch (error) { console.error('[Ncode IPC] Invalid worker message:', error.message); }
      }
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      if (readyReject) readyReject(error);
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      const error = new Error(`Ncode worker exited (code=${code}, signal=${signal})`);
      if (readyReject) readyReject(error);
      for (const [id, pending] of httpPending) {
        if (!pending.res.headersSent) pending.res.status(502).json({ detail: 'Ncode worker stopped' });
        else pending.res.destroy();
        httpPending.delete(id);
      }
      for (const [id, pending] of wsPending) {
        try { pending.socket.close(1011, 'Ncode worker stopped'); } catch {}
        wsPending.delete(id);
      }
      child = undefined;
      readyPromise = undefined;
      readyResolve = undefined;
      readyReject = undefined;
    });
    const originalResolve = readyResolve;
    readyResolve = () => { clearTimeout(timer); readyReject = undefined; originalResolve(); };
  });
  return readyPromise;
}

async function httpHandler(req, res) {
  try {
    await startWorker();
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks);
    const id = randomUUID();
    httpPending.set(id, { res });
    res.on('close', () => {
      if (httpPending.has(id)) {
        httpPending.delete(id);
        try { write({ type: 'cancel', id }); } catch {}
      }
    });
    const original = req.originalUrl || req.url || '/';
    const withoutPrefix = original.replace(/^\/ncode-api(?=\/|\?|$)/, '') || '/';
    const queryAt = withoutPrefix.indexOf('?');
    const pathname = queryAt >= 0 ? withoutPrefix.slice(0, queryAt) : withoutPrefix;
    const query = queryAt >= 0 ? withoutPrefix.slice(queryAt + 1) : '';
    write({
      type: 'http.start', id, method: req.method, path: pathname, query,
      scheme: (req.headers['x-forwarded-proto'] || (req.secure ? 'https' : 'http')).toString().split(',')[0],
      http_version: req.httpVersion,
      headers: Object.entries(req.headers).flatMap(([key, value]) =>
        (Array.isArray(value) ? value : [value]).filter(v => v !== undefined).map(v => [key, String(v)])),
      body: body.toString('base64'),
    });
  } catch (error) {
    console.error('[Ncode IPC] HTTP bridge error:', error);
    if (!res.headersSent) res.status(503).json({ detail: 'Ncode backend is unavailable', error: error.message });
    else res.destroy();
  }
}

function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true, clientTracking: false, maxPayload: 100 * 1024 * 1024 });
  server.on('upgrade', async (req, socket, head) => {
    const url = req.url || '';
    if (!url.startsWith('/ncode-api/ws/')) { socket.destroy(); return; }
    try {
      await startWorker();
      wss.handleUpgrade(req, socket, head, (ws) => {
        const id = randomUUID();
        wsPending.set(id, { socket: ws });
        const pathname = url.replace(/^\/ncode-api/, '').split('?')[0];
        const query = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
        write({
          type: 'ws.start', id, path: pathname, query,
          scheme: String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? 'wss' : 'ws',
          headers: Object.entries(req.headers).map(([key, value]) => [key, String(value)]),
          subprotocols: String(req.headers['sec-websocket-protocol'] || '').split(',').map(s => s.trim()).filter(Boolean),
        });
        ws.on('message', (data, isBinary) => {
          try {
            if (isBinary) write({ type: 'ws.receive', id, bytes: Buffer.from(data).toString('base64') });
            else write({ type: 'ws.receive', id, text: data.toString() });
          } catch { ws.close(1011, 'Ncode worker unavailable'); }
        });
        ws.on('close', (code) => {
          wsPending.delete(id);
          try { write({ type: 'ws.disconnect', id, code }); } catch {}
        });
        ws.on('error', () => {
          wsPending.delete(id);
          try { write({ type: 'ws.disconnect', id, code: 1011 }); } catch {}
        });
      });
    } catch (error) {
      console.error('[Ncode IPC] WebSocket bridge error:', error);
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
    }
  });
  return wss;
}

function stopWorker() {
  const current = child;
  if (!current || current.killed) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => { if (!current.killed) current.kill(); }, 5000);
    current.once('exit', () => { clearTimeout(timer); resolve(); });
    try { write({ type: 'shutdown' }); }
    catch { current.kill(); }
  });
}

module.exports = { httpHandler, startWorker, attachWebSocket, stopWorker };
