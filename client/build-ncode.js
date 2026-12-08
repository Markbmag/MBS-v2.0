const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const frontend = path.join(root, 'services', 'ncode', 'frontend');
const prepare = path.join(root, 'scripts', 'prepare-ncode.mjs');
function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', shell: process.platform === 'win32', env });
  if (result.status !== 0) process.exit(result.status || 1);
}
if (!fs.existsSync(path.join(frontend, 'package.json'))) {
  run('git', ['submodule', 'update', '--init', '--recursive'], root);
}
if (!fs.existsSync(path.join(frontend, 'package.json'))) {
  console.error('Ncode frontend missing. Initialize git submodules first.');
  process.exit(1);
}
run(process.execPath, [prepare], root);
if (!fs.existsSync(path.join(frontend, 'node_modules'))) run('npm', ['install'], frontend);
run('npm', ['run', 'build', '--', '--base=/ncode/'], frontend, { ...process.env, VITE_API_URL: '/ncode-api' });
