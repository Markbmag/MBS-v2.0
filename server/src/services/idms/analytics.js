'use strict';
const mysql = require('mysql2/promise');
let pool;
function database() {
  return (pool ||= mysql.createPool({
    ...require('../../config/notes-db'),
    connectionLimit: 4,
    queueLimit: 32,
    connectTimeout: 3000,
    maxIdle: 2,
    idleTimeout: 30000,
  }));
}
async function rows(sql, params = []) {
  return (await database().query({ sql, timeout: 8000 }, params))[0];
}
function bad(message) {
  return Object.assign(new Error(message), { httpStatus: 400 });
}
function period(q) {
  const dates = [q.from, q.to];
  for (const date of dates.filter(Boolean)) {
    if (
      typeof date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw bad('Некорректная дата периода');
  }
  if (q.from && q.to && q.from > q.to) throw bad('Дата начала позже даты окончания');
  const where = [],
    params = [];
  if (q.from) {
    where.push('claim_date >= ?');
    params.push(q.from);
  }
  if (q.to) {
    where.push('claim_date <= ?');
    params.push(q.to);
  }
  return { where, params };
}
async function people() {
  const list = await rows(
    'SELECT idms_name AS idmsName, display_name AS displayName, enabled FROM people ORDER BY sort_order, id',
  ).catch((err) => {
    if (err.code === 'ER_NO_SUCH_TABLE') return [];
    throw err;
  });
  if (list.length) return list.map((p) => ({ ...p, enabled: Boolean(p.enabled) }));
  return rows(
    'SELECT DISTINCT applicant AS idmsName, applicant AS displayName, 1 AS enabled FROM claims WHERE applicant IS NOT NULL ORDER BY applicant',
  );
}
const resultCodes = {
  agreed: 2,
  preparing: 6,
  prepFinished: 7,
  partialSupp: 9,
  totalSupp: 11,
  returned: 1,
  rejected: 3,
};
function counts(r = {}) {
  const breakdown = Object.fromEntries(
    [...Object.keys(resultCodes), 'noResult'].map((k) => [k, Number(r[k] || 0)]),
  );
  const total = Number(r.total || 0),
    approved = Number(r.approved || 0);
  return { total, approved, approvalRate: total ? Math.round((1000 * approved) / total) / 10 : 0, breakdown };
}
function sum(list) {
  const total = {};
  for (const item of list) {
    for (const [key, value] of Object.entries({
      ...item.breakdown,
      total: item.total,
      approved: item.approved,
    })) {
      total[key] = (total[key] || 0) + value;
    }
  }
  return counts(total);
}
async function summary(q) {
  const { where, params } = period(q);
  const columns = Object.entries(resultCodes).map(
    ([name, code]) => 'COUNT(CASE WHEN process_result = ' + code + ' THEN 1 END) AS ' + name,
  );
  const list = await rows(
    `SELECT applicant, COUNT(*) AS total, COUNT(CASE WHEN process_result IN (2,6,7,9,11) THEN 1 END) AS approved,
    ${columns.join(', ')}, COUNT(CASE WHEN process_result IS NULL THEN 1 END) AS noResult FROM claims
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} GROUP BY applicant ORDER BY total DESC, applicant`,
    params,
  );
  const allApplicants = list.map((r) => ({ applicant: r.applicant, ...counts(r) }));
  const byName = new Map(allApplicants.map((r) => [r.applicant, r]));
  const tracked = await people();
  const selected = tracked
    .filter((p) => p.enabled)
    .map((p) => ({ ...p, ...(byName.get(p.idmsName) || counts()) }));
  const names = new Set(tracked.map((p) => p.idmsName));
  return {
    people: selected,
    totals: sum(selected),
    others: sum(allApplicants.filter((r) => !names.has(r.applicant))),
    allApplicants,
    from: q.from || null,
    to: q.to || null,
    periodLabel: q.from || q.to ? [q.from || '…', q.to || '…'].join(' — ') : 'всё время',
  };
}
const sortKeys = new Set([
  'claim_date',
  'application_no',
  'applicant',
  'model_code',
  'part_no',
  'quantity',
  'process_result',
  'status',
  'claim_status',
  'approved',
  'create_time',
]);
async function claims(q) {
  const { where, params } = period(q);
  for (const [key, col] of Object.entries({
    applicant: 'applicant',
    workflowStatus: 'status',
    claimStatus: 'claim_status',
    processResult: 'process_result',
  })) {
    if (q[key] == null || q[key] === '') continue;
    if (key === 'processResult' && q[key] === 'none') where.push('process_result IS NULL');
    else {
      where.push(col + ' = ?');
      params.push(q[key]);
    }
  }
  if (q.q) {
    where.push('(application_no LIKE ? OR part_no LIKE ? OR part_name LIKE ? OR description LIKE ?)');
    params.push(...Array(4).fill('%' + q.q + '%'));
  }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const sort = sortKeys.has(q.sort) ? q.sort : 'claim_date',
    dir = q.dir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(500, Math.max(1, parseInt(q.limit, 10) || 50)),
    offset = Math.max(0, parseInt(q.offset, 10) || 0);
  const [{ total }] = await rows('SELECT COUNT(*) AS total FROM claims' + clause, params);
  const list = await rows(
    `SELECT claim_id AS claimId, application_no AS applicationNo, applicant, claim_date AS claimDate,
    create_time AS createTime, claim_status AS claimStatus, status, process_result AS processResult, approved, quantity,
    model_code AS modelCode, part_no AS partNo, part_name AS partName, description FROM claims${clause}
    ORDER BY ${sort} ${dir}, application_no ${dir}, claim_id ${dir} LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const nos = list.map((r) => r.applicationNo).filter(Boolean);
  const files = nos.length
    ? await rows(
        'SELECT application_no AS appNo, file_id AS fileId, file_name AS fileName, kind, size_bytes AS sizeBytes FROM claim_attachments WHERE application_no IN (?) ORDER BY file_name,file_id',
        [nos],
      ).catch((err) => {
        if (err.code === 'ER_NO_SUCH_TABLE') return [];
        throw err;
      })
    : [];
  return {
    total,
    sort,
    dir: dir.toLowerCase(),
    rows: list.map((r) => ({
      ...r,
      approved: Boolean(r.approved),
      createTime: utc(r.createTime),
      attachments: files.filter((f) => f.appNo === r.applicationNo),
    })),
  };
}
const utc = (date) => (date ? date.replace(' ', 'T') + 'Z' : null);
async function runs(limit = 25) {
  const list = await rows(
    `SELECT id, started_at AS startedAt, finished_at AS finishedAt, status, trigger_type AS \`trigger\`,
    message,total_fetched AS totalFetched,new_claims AS newClaims,updated_claims AS updatedClaims,duration_ms AS durationMs
    FROM collect_runs ORDER BY id DESC LIMIT ?`,
    [Math.min(100, Math.max(1, parseInt(limit, 10) || 25))],
  );
  return list.map((r) => ({ ...r, startedAt: utc(r.startedAt), finishedAt: utc(r.finishedAt) }));
}
async function settings() {
  const list = await rows('SELECT k,v FROM settings WHERE k IN (?)', [
    [
      'schedule_enabled',
      'interval_value',
      'interval_unit',
      'next_run_at',
      'attachments_last_run_at',
      'attachments_last_status',
      'attachments_last_message',
    ],
  ]).catch((err) => {
    if (err.code === 'ER_NO_SUCH_TABLE') return [];
    throw err;
  });
  return Object.fromEntries(list.map((r) => [r.k, r.v]));
}
async function saveSettings(obj) {
  await rows('INSERT INTO settings (k,v) VALUES ? ON DUPLICATE KEY UPDATE v=VALUES(v)', [
    Object.entries(obj).map(([k, v]) => [k, String(v)]),
  ]);
}
module.exports = { database, rows, bad, people, summary, claims, runs, settings, saveSettings };
