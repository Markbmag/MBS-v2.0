'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const waitCell = new Int32Array(new SharedArrayBuffer(4));

function ensureNcodeSubmodule(root) {
  const frontendManifest = path.join(root, 'services', 'ncode', 'frontend', 'package.json');
  const backendRequirements = path.join(root, 'services', 'ncode', 'backend', 'requirements.txt');
  const ready = () => fs.existsSync(frontendManifest) && fs.existsSync(backendRequirements);
  if (ready()) return;

  const lockPath = path.join(root, '.ncode-submodule-init.lock');
  const deadline = Date.now() + 30 * 60 * 1000;
  let lockFd = null;

  while (!ready() && Date.now() < deadline) {
    try {
      lockFd = fs.openSync(lockPath, 'wx');
      fs.writeSync(lockFd, String(process.pid));
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        const stat = fs.statSync(lockPath);
        if (Date.now() - stat.mtimeMs > 30 * 60 * 1000) fs.unlinkSync(lockPath);
      } catch (_) {}
      if (!ready()) Atomics.wait(waitCell, 0, 0, 500);
    }
  }

  if (ready()) {
    if (lockFd !== null) {
      try { fs.closeSync(lockFd); } catch (_) {}
      try { fs.unlinkSync(lockPath); } catch (_) {}
    }
    return;
  }
  if (lockFd === null) {
    throw new Error('Timed out waiting for Ncode submodule initialization.');
  }

  try {
    const result = spawnSync('git', ['submodule', 'update', '--init', '--recursive'], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
      timeout: 30 * 60 * 1000,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      throw new Error(`git submodule update failed with exit code ${result.status}`);
    }
    if (!ready()) {
      throw new Error('Ncode submodule was not populated: frontend/package.json or backend/requirements.txt is missing.');
    }
  } finally {
    try { fs.closeSync(lockFd); } catch (_) {}
    try { fs.unlinkSync(lockPath); } catch (_) {}
  }
}

module.exports = ensureNcodeSubmodule;
