'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const frontend = path.join(root, 'services', 'ncode', 'frontend');
const npm = 'npm';
const crypto = require('node:crypto');

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, {
    cwd, env, stdio: 'inherit', windowsHide: true, shell: process.platform === 'win32' && command === 'npm',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(frontend, 'package-lock.json'))).digest('hex');
const marker = path.join(frontend, 'node_modules', '.mbs-lock-hash');
if (!fs.existsSync(marker) || fs.readFileSync(marker, 'utf8') !== hash) {
  run(npm, ['ci'], frontend);
  fs.writeFileSync(marker, hash);
}
run(npm, ['run', 'build', '--', '--base=/ncode/'], frontend, {
  ...process.env,
  VITE_API_URL: '/ncode-api',
  VITE_MBS_EMBEDDED: '1',
});
