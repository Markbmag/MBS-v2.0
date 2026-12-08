'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const waitCell = new Int32Array(new SharedArrayBuffer(4));
const DOWNLOAD_SCRIPT = path.join(__dirname, 'download-ncode.py');

function runPython(root) {
  const candidates = process.platform === 'win32'
    ? [{ command: 'py', args: ['-3'] }, { command: 'python', args: [] }]
    : [{ command: process.env.PYTHON || 'python3', args: [] }, { command: 'python', args: [] }];

  let lastError = null;
  for (const candidate of candidates) {
    const result = spawnSync(candidate.command, [...candidate.args, DOWNLOAD_SCRIPT, path.join(root, 'services', 'ncode')], {
      cwd: root,
      stdio: 'inherit',
      windowsHide: true,
      timeout: 30 * 60 * 1000,
    });
    if (!result.error && result.status === 0) return;
    lastError = result.error || new Error(`Ncode download failed with exit code ${result.status}`);
    if (result.error && result.error.code !== 'ENOENT') break;
  }
  throw new Error(
    'Не удалось подготовить Ncode. Нужен Python 3 и доступ к GitHub при первом запуске. ' +
    (lastError ? lastError.message : '')
  );
}

function ensureNcodeSubmodule(root) {
  const frontendManifest = path.join(root, 'services', 'ncode', 'frontend', 'package.json');
  const backendRequirements = path.join(root, 'services', 'ncode', 'backend', 'requirements.txt');
  const ready = () => fs.existsSync(frontendManifest) && fs.existsSync(backendRequirements);
  if (ready()) return;

  const lockPath = path.join(root, '.ncode-download.lock');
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
    throw new Error('Timed out waiting for Ncode source download.');
  }

  try {
    runPython(root);
    if (!ready()) {
      throw new Error('Ncode archive downloaded, but frontend/package.json or backend/requirements.txt is missing.');
    }
  } finally {
    try { fs.closeSync(lockFd); } catch (_) {}
    try { fs.unlinkSync(lockPath); } catch (_) {}
  }
}

module.exports = ensureNcodeSubmodule;
