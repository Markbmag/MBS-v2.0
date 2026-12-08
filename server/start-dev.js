const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const ncode = path.join(root, 'services', 'ncode');
const backend = path.join(ncode, 'backend');
const venv = path.join(ncode, '.venv');
const python = path.join(venv, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const marker = path.join(venv, '.requirements-installed');
const requirements = path.join(backend, 'requirements.txt');

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status || 1);
}

function ensureNcode() {
  if (!fs.existsSync(path.join(backend, 'app', 'main.py'))) {
    console.log('[Ncode] Initializing submodule...');
    run('git', ['submodule', 'update', '--init', '--recursive']);
  }
  if (!fs.existsSync(path.join(backend, 'app', 'main.py'))) {
    throw new Error('Ncode source is missing. Clone MBS with --recurse-submodules.');
  }
  run(process.execPath, [path.join(root, 'scripts', 'prepare-ncode.mjs')]);
  if (!fs.existsSync(python)) {
    console.log('[Ncode] Creating Python virtual environment...');
    run(process.platform === 'win32' ? 'py' : 'python3',
      process.platform === 'win32' ? ['-3', '-m', 'venv', venv] : ['-m', 'venv', venv]);
  }
  const requirementsMtime = fs.statSync(requirements).mtimeMs;
  const markerValue = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8') : '';
  if (!markerValue.includes(String(requirementsMtime))) {
    console.log('[Ncode] Installing Python dependencies (first run or requirements changed)...');
    run(python, ['-m', 'pip', 'install', '-r', requirements]);
    fs.writeFileSync(marker, String(requirementsMtime));
  }
  fs.mkdirSync(path.join(root, 'server', 'data', 'ncode'), { recursive: true });
}

try {
  ensureNcode();
  if (!fs.existsSync(path.join(__dirname, 'node_modules', 'ws'))) {
    console.log('[MBS] Installing server dependencies required by the Ncode WebSocket bridge...');
    run('npm', ['install'], __dirname);
  }
}
catch (error) { console.error('[Ncode] Setup failed:', error.message); process.exit(1); }

const env = {
  ...process.env,
  NCODE_BACKEND_DIR: backend,
  NCODE_PYTHON: python,
  NCODE_APP_DB: path.join(root, 'server', 'data', 'ncode', 'ncode.sqlite'),
  PORT: '40000',
};
const server = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
  cwd: __dirname, stdio: 'inherit', env,
});
server.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { if (!server.killed) server.kill(signal); });
}
