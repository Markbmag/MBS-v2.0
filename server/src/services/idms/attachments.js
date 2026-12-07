'use strict';
const fs = require('node:fs/promises');
const { createWriteStream } = require('node:fs');
const { pipeline } = require('node:stream/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { database, rows, settings, saveSettings, bad } = require('./analytics');
const { withSession, SITE } = require('./source');
const baseDir = () =>
  path.resolve(__dirname, '../../..', process.env.IDMS_ATTACHMENTS_DIR || 'data/idms/attachments');
const MAX_BYTES = 30 * 1024 * 1024;
let active = false;
let progress = null;

function extract(detail) {
  const files = new Map();
  function walk(value, kind) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach((item) => walk(item, kind));
      return;
    }
    const id = value.fileId || value.fileID;
    const name = value.fileName || value.name;
    if (typeof id === 'string' && typeof name === 'string' && id && name) files.set(id, { id, name, kind });
    for (const [key, child] of Object.entries(value)) {
      if (/attach|file|picture|image|detail|approval/i.test(key)) walk(child, kind);
    }
  }
  for (const [key, kind] of Object.entries({
    claimDetails: 'excel',
    damagedFile: 'picture',
    attachmentsApprove: 'review',
    approvalList: 'review',
    details: 'file',
  }))
    walk(detail[key], kind);
  return [...files.values()];
}

async function fileFor(relative) {
  if (!relative) return null;
  const root = await fs.realpath(baseDir());
  const full = await fs.realpath(path.resolve(root, relative)).catch(() => null);
  return full && full.startsWith(root + path.sep) ? full : null;
}

async function readDetail(page, url, renew) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await page.request.get(url, { timeout: 45000 });
    try {
      if (response.ok()) {
        const data = await response.json();
        if (!data.payload) throw new Error('В карточке нет данных');
        return data.payload;
      }
      if (attempt || ![401, 403].includes(response.status()))
        throw new Error('IDMS HTTP ' + response.status());
    } finally {
      await response.dispose();
    }
    await renew();
  }
}

async function downloadOriginal(page, id, renew, temp) {
  const url = SITE + '/api/v1/files/' + encodeURIComponent(id);
  for (let attempt = 0; attempt < 2; attempt++) {
    const cookies = await page.context().cookies(url);
    const cookie = cookies.map((c) => c.name + '=' + c.value).join('; ');
    const response = await fetch(url, { headers: { cookie }, signal: AbortSignal.timeout(90000) });
    if (!response.ok) {
      await response.body?.cancel();
      if (!attempt && [401, 403].includes(response.status)) {
        await renew();
        continue;
      }
      throw new Error('IDMS HTTP ' + response.status);
    }
    if (
      /text\/html/i.test(response.headers.get('content-type') || '') ||
      Number(response.headers.get('content-length')) > MAX_BYTES
    ) {
      await response.body.cancel();
      throw new Error('Недопустимый формат или размер файла');
    }
    let bytes = 0;
    await pipeline(
      response.body,
      async function* (source) {
        for await (const chunk of source) {
          bytes += chunk.length;
          if (bytes > MAX_BYTES) throw new Error('Файл больше 30 МБ');
          yield chunk;
        }
      },
      createWriteStream(temp, { flags: 'wx' }),
    );
    return bytes;
  }
}
async function storeFile(page, renew, claim, item) {
  const [existing] = await rows('SELECT relative_path AS rel FROM claim_attachments WHERE file_id=?', [
    item.id,
  ]);
  if (existing && (await fileFor(existing.rel))) return false;
  const hash = createHash('sha256').update(item.id).digest('hex');
  const target = path.join(baseDir(), hash),
    temp = target + '.' + randomUUID();
  try {
    const size = await downloadOriginal(page, item.id, renew, temp);
    await fs.rename(temp, target);
    await rows(
      `INSERT INTO claim_attachments (file_id,claim_id,application_no,applicant,file_name,kind,relative_path,size_bytes,downloaded_at)
      VALUES (?,?,?,?,?,?,?,?,UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE relative_path=VALUES(relative_path),size_bytes=VALUES(size_bytes),
      file_name=VALUES(file_name),application_no=VALUES(application_no),downloaded_at=UTC_TIMESTAMP()`,
      [item.id, claim.claim_id, claim.application_no, claim.applicant, item.name, item.kind, hash, size],
    );
  } finally {
    await fs.rm(temp, { force: true });
  }
  return true;
}
async function sync(conn) {
  const queue = await rows(`SELECT c.claim_id,c.application_no,c.applicant,c.last_seen FROM claims c
    JOIN people p ON p.idms_name=c.applicant AND p.enabled=1
    LEFT JOIN idms_attachment_scans s ON s.claim_id=c.claim_id
    WHERE s.claim_id IS NULL OR s.source_seen<c.last_seen ORDER BY c.claim_id`);
  progress.totalClaims = queue.length;
  await fs.mkdir(baseDir(), { recursive: true });
  if (queue.length)
    await withSession(async (page, renew) => {
      for (const claim of queue) {
        progress.current = claim.application_no;
        try {
          const detail = await readDetail(
            page,
            SITE + '/sales/api/v1/kdClaims/' + encodeURIComponent(claim.claim_id) + '?isDetail=true&action=7',
            renew,
          );
          for (const item of extract(detail))
            if (await storeFile(page, renew, claim, item)) progress.filesDownloaded++;
          await conn.execute(
            'INSERT INTO idms_attachment_scans (claim_id,source_seen) VALUES (?,?) ON DUPLICATE KEY UPDATE source_seen=VALUES(source_seen)',
            [claim.claim_id, claim.last_seen],
          );
        } catch {
          progress.errors++;
        }
        progress.scannedClaims++;
      }
    });
}
async function trigger() {
  if (active) return false;
  active = true;
  let conn;
  try {
    conn = await database().getConnection();
    const [[person]] = await conn.query('SELECT COUNT(*) AS total FROM people WHERE enabled=1');
    if (!person.total) throw bad('Для сбора вложений укажите сотрудников в справочнике people.');
    const [[lock]] = await conn.query(
      "SELECT GET_LOCK(SHA2(CONCAT(DATABASE(),'.idms.collect'),256),0) AS ok",
    );
    if (!lock.ok) {
      conn.release();
      active = false;
      return false;
    }
  } catch (e) {
    if (conn) conn.destroy();
    active = false;
    throw e;
  }
  progress = { totalClaims: 0, scannedClaims: 0, filesDownloaded: 0, errors: 0, current: null };
  (async () => {
    try {
      await sync(conn);
      await saveSettings({
        attachments_last_status: progress.errors ? 'error' : 'ok',
        attachments_last_run_at: Date.now(),
        attachments_last_message: `Проверено заявок: ${progress.scannedClaims}. Скачано файлов: ${progress.filesDownloaded}. Ошибок: ${progress.errors}.`,
      });
    } catch (e) {
      await saveSettings({
        attachments_last_status: 'error',
        attachments_last_run_at: Date.now(),
        attachments_last_message:
          'Не удалось завершить сбор вложений. Проверьте соединение, настройки робота и таблицы IDMS.',
      });
      console.error('[IDMS] Вложения:', e.code || e.name);
    } finally {
      conn.destroy();
      active = false;
      progress.current = null;
    }
  })().catch((e) => console.error('[IDMS] Статус вложений:', e.code || e.name));
  return true;
}
async function status() {
  const [totals] = await rows(
    'SELECT COUNT(*) AS files,COALESCE(SUM(size_bytes),0) AS bytes FROM claim_attachments',
  );
  const s = await settings();
  return {
    ...totals,
    running: active,
    progress,
    lastStatus: s.attachments_last_status,
    lastMessage: s.attachments_last_message,
    lastRunAt: Number(s.attachments_last_run_at) || null,
  };
}
async function download(id) {
  if (typeof id !== 'string' || !id || id.length > 64) throw bad('Неверный идентификатор файла');
  const [meta] = await rows(
    'SELECT relative_path AS rel,file_name AS name FROM claim_attachments WHERE file_id=?',
    [id],
  );
  const file = meta && (await fileFor(meta.rel));
  if (!file) throw Object.assign(new Error('Файл отсутствует на сервере'), { httpStatus: 404 });
  return { file, name: path.basename(meta.name || 'attachment') };
}
module.exports = { trigger, status, download, extract };
