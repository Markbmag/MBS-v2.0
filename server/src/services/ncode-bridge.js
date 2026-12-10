'use strict';

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const readline = require('readline');

const ROOT = path.resolve(__dirname, '../../../');
const NCODE_ROOT = path.join(ROOT, 'services', 'ncode');
const PYTHON_ROOT = path.join(NCODE_ROOT, 'backend');
const VENV = path.join(NCODE_ROOT, '.venv');
const PYTHON = process.platform === 'win32'
  ? path.join(VENV, 'Scripts', 'python.exe')
  : path.join(VENV, 'bin', 'python');
const REQUIREMENTS = path.join(ROOT, 'server', 'workspace-requirements.txt');
const MARKER = path.join(VENV, '.mbs-requirements.sha256');

let child = null;
let startingPromise = null;
let readyPromise = null;
let readyResolve = null;
let readyReject = null;
let readyTimer = null;
let nextId = 1;
const pending = new Map();

function runChecked(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(command, args, {cwd: options.cwd || ROOT, stdio: 'inherit', windowsHide:true});
    proc.once('error', reject);
    proc.once('exit', code => code === 0 ? resolve() : reject(new Error(command + ' exit ' + code)));
  });
}

function usablePython(command, args = []) {
  const probe = 'import sys, venv; sys.exit(0 if sys.version_info >= (3, 11) else 1)';
  return new Promise(resolve => {
    execFile(command, [...args, '-c', probe], { windowsHide: true, timeout: 10000 },
      error => resolve(!error));
  });
}

async function findPython() {
  const candidates = [];
  for (const command of [process.env.MBS_PYTHON, process.env.PYTHON]) {
    if (command) candidates.push([command, []]);
  }
  if (process.platform === 'win32') {
    candidates.push(['py', ['-3']], ['python', []], ['python3', []]);
    const roots = [process.env.ProgramFiles, process.env.LocalAppData &&
      path.join(process.env.LocalAppData, 'Programs', 'Python')];
    for (const root of roots.filter(Boolean)) {
      let entries;
      try { entries = await fs.promises.readdir(root, {withFileTypes: true}); }
      catch { continue; }
      for (const entry of entries) {
        if (entry.isDirectory() && /^Python3[0-9]+$/i.test(entry.name)) {
          candidates.push([path.join(root, entry.name, 'python.exe'), []]);
        }
      }
    }
  } else candidates.push(['python3', []]);
  for (const [command, args] of candidates) {
    if (await usablePython(command, args)) return [command, args];
  }
  throw new Error('Kanban и Search: учётной записи службы MBS нужен Python 3.11+ с venv. ' +
    'Установите Python для всех пользователей или задайте в server/.env MBS_PYTHON с полным путём к python.exe.');
}

async function ensurePythonEnvironment() {
  if (!fs.existsSync(REQUIREMENTS)) {
    throw new Error('Не найден server/workspace-requirements.txt для встроенного Python runtime MBS.');
  }
  fs.mkdirSync(path.dirname(VENV), { recursive: true });
  if (!fs.existsSync(PYTHON) || !(await usablePython(PYTHON))) {
    const [command, args] = await findPython();
    if (fs.existsSync(VENV)) await fs.promises.rename(VENV, VENV + '.backup-' + Date.now());
    await runChecked(command, [...args, '-m', 'venv', VENV]);
  }
  const digest = crypto.createHash('sha256').update(fs.readFileSync(REQUIREMENTS)).digest('hex');
  const installed = fs.existsSync(MARKER) ? fs.readFileSync(MARKER, 'utf8').trim() : '';
  if (digest !== installed) {
    await runChecked(PYTHON, ['-m', 'pip', 'install', '-r', REQUIREMENTS], { cwd: PYTHON_ROOT });
    fs.writeFileSync(MARKER, digest, 'utf8');
  }
  fs.mkdirSync(path.join(ROOT, 'server', 'data', 'ncode'), { recursive: true });
}

function send(message) {
  if (!child || !child.stdin || child.stdin.destroyed) {
    throw new Error('Ncode IPC process is not running');
  }
  child.stdin.write(JSON.stringify(message) + '\n');
}

function responseHeaders(headers) {
  const result = [];
  for (const [name, encoded] of headers || []) {
    const lower = String(name).toLowerCase();
    if (['connection', 'transfer-encoding', 'keep-alive', 'upgrade'].includes(lower)) continue;
    result.push(name, Buffer.from(encoded, 'base64').toString('latin1'));
  }
  return result;
}

function handleMessage(message) {
  if (message.type === 'ready') {
    if (readyTimer) clearTimeout(readyTimer);
    readyTimer = null;
    if (readyResolve) readyResolve();
    readyResolve = null;
    readyReject = null;
    return;
  }
  const item = pending.get(String(message.id));
  if (!item) return;
  if (message.type === 'http.start' && item.res) {
    item.started = true;
    item.res.writeHead(message.status || 200, responseHeaders(message.headers));
  } else if (message.type === 'http.chunk' && item.res) {
    if (!item.started) {
      item.started = true;
      item.res.writeHead(200);
    }
    item.res.write(Buffer.from(message.data || '', 'base64'));
  } else if (message.type === 'http.end' && item.res) {
    item.res.end();
    pending.delete(String(message.id));
  } else if (message.type === 'ws.send' && item.ws && item.ws.readyState === 1) {
    if (message.binary !== undefined) item.ws.send(Buffer.from(message.binary, 'base64'), { binary: true });
    else item.ws.send(message.text || '');
  } else if (message.type === 'ws.close' && item.ws) {
    if (item.ws.readyState === 1 || item.ws.readyState === 0) {
      item.ws.close(message.code || 1000, String(message.reason || '').slice(0, 120));
    }
    pending.delete(String(message.id));
  }
}

function onProcessExit(code, signal) {
  const error = new Error(`Ncode IPC process stopped (code=${code}, signal=${signal || ''})`);
  if (readyTimer) clearTimeout(readyTimer);
  readyTimer = null;
  if (readyReject) readyReject(error);
  readyResolve = null;
  readyReject = null;
  for (const [id, item] of pending) {
    if (item.res && !item.res.headersSent) {
      item.res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      item.res.end(JSON.stringify({ detail: 'Ncode backend stopped' }));
    } else if (item.res && !item.res.writableEnded) {
      item.res.destroy(error);
    }
    if (item.ws && item.ws.readyState < 2) item.ws.close(1011, 'Ncode backend stopped');
    pending.delete(id);
  }
  child = null;
}

async function start() {
  if (child) return readyPromise;
  if (startingPromise) return startingPromise;

  startingPromise = (async () => {
    await ensurePythonEnvironment();
    if (child) return readyPromise;
    child = spawn(PYTHON, [path.join(ROOT, 'server', 'ncode_bridge.py')], {
      cwd: PYTHON_ROOT,
      env: {
        ...process.env,
        PYTHONUNBUFFERED: '1',
        PYTHONIOENCODING: 'utf-8',
        // MBS workspace cookie is the single authentication boundary for the embedded API.
        // Ncode's standalone user/session database must not prompt for a second account.
        NCODE_AUTH_ENABLED: '0',
        PYTHONPATH: [PYTHON_ROOT, process.env.PYTHONPATH || ''].filter(Boolean).join(path.delimiter),
      },
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
    });
    const current = child;
    const lines = readline.createInterface({ input: current.stdout });
    lines.on('line', (line) => {
      try { handleMessage(JSON.parse(line)); }
      catch (error) { console.error('[Ncode IPC] Invalid message:', error.message); }
    });
    current.on('error', (error) => {
      if (readyReject) readyReject(error);
      onProcessExit(null, error.message);
    });
    current.on('exit', onProcessExit);
    readyPromise = new Promise((resolve, reject) => {
      readyResolve = resolve;
      readyReject = reject;
      readyTimer = setTimeout(() => {
        if (readyReject) {
          readyReject(new Error('Ncode did not become ready within 120 seconds'));
          readyResolve = null;
          readyReject = null;
          readyTimer = null;
          if (child) child.kill();
        }
      }, 120000);
      readyTimer.unref();
    });
    return readyPromise;
  })();

  try {
    return await startingPromise;
  } finally {
    startingPromise = null;
  }
}

function makeScope(req, pathname) {
  const url = new URL(pathname, 'http://localhost');
  const forwardedHost = req.headers['x-forwarded-host'];
  const headers = Object.entries(req.headers || {})
    .filter(([name]) => !['sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'transfer-encoding'].includes(name.toLowerCase()))
    .map(([name, value]) => {
      const headerValue = name.toLowerCase() === 'host' && forwardedHost
        ? forwardedHost
        : (Array.isArray(value) ? value.join(', ') : String(value));
      return [name.toLowerCase(), Buffer.from(headerValue).toString('base64')];
    });
  const rawPath = url.pathname;
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const remote = forwarded || (req.socket && req.socket.remoteAddress) || '127.0.0.1';
  const serverName = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const host = serverName.startsWith('[') ? serverName.slice(1, serverName.indexOf(']')) : serverName.split(':')[0];
  const portPart = serverName.match(/:(\d+)$/);
  const forwardedProto = String(req.headers['x-forwarded-proto'] || (req.socket && req.socket.encrypted ? 'https' : 'http')).split(',')[0].trim();
  const isWebSocket = String(req.headers.upgrade || '').toLowerCase() === 'websocket';
  const scheme = isWebSocket ? (forwardedProto === 'https' || forwardedProto === 'wss' ? 'wss' : 'ws') : (forwardedProto === 'https' ? 'https' : 'http');
  const forwardedPort = Number(String(req.headers['x-forwarded-port'] || '').split(',')[0]) || null;
  return {
    method: req.method || 'GET',
    scheme,
    path: decodeURIComponent(url.pathname),
    raw_path: Buffer.from(rawPath).toString('base64'),
    query_string: Buffer.from(url.search.slice(1)).toString('base64'),
    headers,
    http_version: req.httpVersion || '1.1',
    server: [host, forwardedPort || (portPart ? Number(portPart[1]) : 40000)],
    subprotocols: String(req.headers['sec-websocket-protocol'] || '').split(',').map((value) => value.trim()).filter(Boolean),
    client: [remote, req.socket && req.socket.remotePort || 0],
  };
}

async function httpMiddleware(req, res, next) {
  // The MBS HTTP listener may start before Python's first-run venv setup finishes.
  // Wait for the shared startup promise so the first Kanban request does not fail
  // with a transient 503 while dependencies are being installed.
  try {
    if (!child) await start();
  } catch (error) {
    res.status(503).json({ detail: 'Ncode backend could not start', error: error.message });
    return;
  }
  if (!child) {
    res.status(503).json({ detail: 'Ncode IPC is not running. Restart the MBS backend.' });
    return;
  }
  const original = req.originalUrl || req.url || '/ncode-api';
  const forwarded = original.replace(/^\/ncode-api(?=\/|\?|$)/, '') || '/';
  const id = String(nextId++);
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  pending.set(id, { type: 'http', res, started: false });
  res.on('close', () => {
    if (!res.writableEnded && pending.has(id)) {
      pending.delete(id);
      try { send({ type: 'http.disconnect', id }); } catch (_) {}
    }
  });
  try {
    send({ type: 'http.start', id, scope: makeScope(req, forwarded) });
    send({ type: 'http.body', id, data: body.toString('base64') });
  } catch (error) {
    pending.delete(id);
    if (!res.headersSent) res.status(502).json({ detail: 'Ncode IPC request failed', error: error.message });
    else res.destroy(error);
  }
}

function handleWebSocket(req, ws) {
  if (!child) {
    ws.close(1011, 'Ncode IPC is not running');
    return;
  }
  const id = String(nextId++);
  const forwarded = (req.url || '/').replace(/^\/ncode-api(?=\/|\?|$)/, '') || '/';
  pending.set(id, { type: 'ws', ws });
  try {
    send({ type: 'ws.start', id, scope: makeScope(req, forwarded) });
  } catch (error) {
    pending.delete(id);
    ws.close(1011, 'Ncode IPC request failed');
    return;
  }
  ws.on('message', (data, isBinary) => {
    if (!pending.has(id)) return;
    try {
      if (isBinary) send({ type: 'ws.message', id, binary: Buffer.from(data).toString('base64') });
      else send({ type: 'ws.message', id, text: Buffer.from(data).toString('utf8') });
    } catch (_) { ws.close(1011, 'Ncode IPC unavailable'); }
  });
  ws.on('close', (code, reason) => {
    if (!pending.has(id)) return;
    pending.delete(id);
    try { send({ type: 'ws.disconnect', id, code, reason: reason.toString('utf8') }); } catch (_) {}
  });
  ws.on('error', () => {
    pending.delete(id);
    try { send({ type: 'ws.disconnect', id, code: 1006 }); } catch (_) {}
  });
}

function stop() {
  if (child) {
    try { send({ type: 'shutdown' }); } catch (_) {}
    child.kill();
    child = null;
  }
}

module.exports = { start, stop, httpMiddleware, handleWebSocket };
