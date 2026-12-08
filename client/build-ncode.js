'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const ncode = path.join(root, 'services', 'ncode');
const frontend = path.join(ncode, 'frontend');
const npm = 'npm';

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, {
    cwd, env, stdio: 'inherit', windowsHide: true, shell: process.platform === 'win32' && command === 'npm',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

if (!fs.existsSync(path.join(frontend, 'package.json'))) {
  run('git', ['submodule', 'update', '--init', '--recursive'], root);
}
run(process.execPath, [path.join(root, 'scripts', 'prepare-ncode.mjs')], root);

if (!fs.existsSync(path.join(frontend, 'node_modules'))) {
  run(npm, ['ci'], frontend);
}
run(npm, ['run', 'build', '--', '--base=/ncode/'], frontend, {
  ...process.env,
  VITE_API_URL: '/ncode-api',
});
