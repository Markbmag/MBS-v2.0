const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const ncode = path.join(root, 'services', 'ncode');
const backend = path.join(ncode, 'backend');
const venv = path.join(ncode, '.venv');
const python = path.join(venv, 'Scripts', 'python.exe');
const marker = path.join(venv, '.requirements-installed');

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', ...options });
  if (result.status !== 0) process.exit(result.status || 1);
}
function ensureNcode() {
  if (!fs.existsSync(path.join(backend, 'app', 'main.py'))) {
    console.log('[Ncode] Initializing Ncode submodule...');
    run('git', ['submodule', 'update', '--init', '--recursive']);
  }
  if (!fs.existsSync(path.join(backend, 'app', 'main.py'))) {
    console.error('[Ncode] Source files not found. Clone MBS with its submodules.');
    process.exit(1);
  }
  console.log('[Ncode] Preparing integrated routes...');
  run(process.execPath, [path.join(root, 'scripts', 'prepare-ncode.mjs')]);
  if (!fs.existsSync(python)) {
    console.log('[Ncode] Creating Python environment...');
    if (process.platform === 'win32') run('py', ['-3', '-m', 'venv', venv]);
    else run('python3', ['-m', 'venv', venv]);
  }
  if (!fs.existsSync(marker)) {
    console.log('[Ncode] Installing Python dependencies (first run only)...');
    run(python, ['-m', 'pip', 'install', '-r', path.join(backend, 'requirements.txt')]);
    fs.writeFileSync(marker, 'installed');
  }
  fs.mkdirSync(path.join(root, 'server', 'data', 'ncode'), { recursive: true });
}

ensureNcode();
const env = {
  ...process.env,
  NCODE_HOST: '127.0.0.1',
  NCODE_PORT: '4082',
  NCODE_APP_DB: path.join(root, 'server', 'data', 'ncode', 'ncode.sqlite'),
};
const children = [];
function stop() {
  for (const child of children) if (!child.killed) child.kill();
}
const main = spawn(process.execPath, [path.join(__dirname, 'server.js')], { cwd: __dirname, stdio: 'inherit', env });
children.push(main);
const api = spawn(python, ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', '4082'], { cwd: backend, stdio: 'inherit', env });
children.push(api);
for (const child of children) child.on('exit', (code) => {
  stop();
  process.exit(code ?? 0);
});
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });
