const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const ncodeFrontend = path.join(root, 'services', 'ncode', 'frontend');
const ncodePackage = path.join(ncodeFrontend, 'package.json');
const ncodeModules = path.join(ncodeFrontend, 'node_modules');
const prepare = path.join(root, 'scripts', 'prepare-ncode.mjs');

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) process.exit(result.status || 1);
}
if (!fs.existsSync(ncodePackage)) {
  console.error('[Ncode] Frontend source not found. Clone MBS with its submodules.');
  process.exit(1);
}
console.log('[Ncode] Preparing integrated frontend...');
run(process.execPath, [prepare], root);
if (!fs.existsSync(ncodeModules)) {
  console.log('[Ncode] Installing frontend dependencies (first run only)...');
  run('npm', ['install'], ncodeFrontend);
}

const vite = path.join(__dirname, 'node_modules', 'vite', 'bin', 'vite.js');
const ncodeVite = path.join(ncodeModules, 'vite', 'bin', 'vite.js');
const children = [
  spawn(process.execPath, [vite, '--host', '0.0.0.0', '--port', '30000', '--strictPort'], { cwd: __dirname, stdio: 'inherit', env: process.env }),
  spawn(process.execPath, [ncodeVite, '--host', '127.0.0.1', '--port', '5174', '--strictPort'], { cwd: ncodeFrontend, stdio: 'inherit', env: process.env }),
];
function stop() {
  for (const child of children) if (!child.killed) child.kill();
}
for (const child of children) child.on('exit', (code) => {
  stop();
  process.exit(code ?? 0);
});
process.on('SIGINT', () => { stop(); process.exit(0); });
process.on('SIGTERM', () => { stop(); process.exit(0); });
