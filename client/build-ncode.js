'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const ncode = path.join(root, 'services', 'ncode');
const frontend = path.join(root, '.mbs-build', 'frontend');
const npm = 'npm';
const crypto = require('node:crypto');

function run(command, args, cwd, env = process.env) {
  const result = spawnSync(command, args, {
    cwd, env, stdio: 'inherit', windowsHide: true, shell: process.platform === 'win32' && command === 'npm',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

fs.mkdirSync(frontend, {recursive:true});
for (const dir of ['src', 'e2e', 'tests']) fs.rmSync(path.join(frontend, dir), {recursive:true, force:true});
fs.cpSync(path.join(ncode, 'frontend'), frontend, {recursive:true, filter: source => !['dist', 'node_modules'].includes(path.basename(source))});
run(process.execPath, [path.join(root, 'scripts', 'prepare-ncode.mjs')], root);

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
