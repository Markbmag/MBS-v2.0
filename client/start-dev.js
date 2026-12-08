const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const ncodeFrontend = path.join(root, 'services', 'ncode', 'frontend');
const ncodePackage = path.join(ncodeFrontend, 'package.json');
const ncodeModules = path.join(ncodeFrontend, 'node_modules');
const dependencyMarker = path.join(__dirname, 'node_modules', '.ncode-deps-installed');
const lockFile = path.join(ncodeFrontend, 'package-lock.json');
const prepare = path.join(root, 'scripts', 'prepare-ncode.mjs');

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32', env });
  if (result.status !== 0) process.exit(result.status || 1);
}

if (!fs.existsSync(ncodePackage)) {
  console.log('[Ncode] Initializing source submodule...');
  run('git', ['submodule', 'update', '--init', '--recursive'], root);
}
if (!fs.existsSync(ncodePackage)) {
  console.error('[Ncode] Frontend source missing. Clone MBS with --recurse-submodules.');
  process.exit(1);
}
run(process.execPath, [prepare], root);
const dependencyStamp = [fs.statSync(ncodePackage).mtimeMs, fs.existsSync(lockFile) ? fs.statSync(lockFile).mtimeMs : 'no-lock'].join(':');
if (!fs.existsSync(ncodeModules) || !fs.existsSync(dependencyMarker) || fs.readFileSync(dependencyMarker, 'utf8') !== dependencyStamp) {
  console.log('[Ncode] Installing or updating frontend dependencies...');
  run('npm', ['install', '--no-audit', '--no-fund'], ncodeFrontend);
  fs.writeFileSync(dependencyMarker, dependencyStamp);
}
console.log('[Ncode] Building frontend into the shared MBS origin...');
run('npm', ['run', 'build', '--', '--base=/ncode/'], ncodeFrontend, { ...process.env, VITE_API_URL: '/ncode-api' });

const vite = path.join(__dirname, 'node_modules', 'vite', 'bin', 'vite.js');
const child = spawn(process.execPath, [vite, '--host', '0.0.0.0', '--port', '30000', '--strictPort'], {
  cwd: __dirname, stdio: 'inherit', env: process.env,
});
child.on('exit', (code) => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => { if (!child.killed) child.kill(signal); });
}
