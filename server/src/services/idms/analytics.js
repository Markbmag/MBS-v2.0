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
function period(q = {}) {
  for (const date of [q.from, q.to].filter(Boolean)) {
    if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        new Date(date).toISOString().slice(0, 10) !== date) {
      throw bad('Некорректная дата периода');
    }
  }
  if (q.from && q.to && q.from > q.to) throw bad('Дата начала позже даты окончания');
  const where = [], params = [];
  if (q.from) { where.push('c.claim_date >= ?'); params.push(q.from); }
  if (q.to) { where.push('c.claim_date <= ?'); params.push(q.to); }
  return { where, params };
}
async function people() {
  const list = await rows(
    'SELECT idms_name AS idmsName, display_name AS displayName, enabled FROM analysts_idms ORDER BY sort_order, id'
  );
  if (list.length) return list.map(p => ({ ...p, enabled: Boolean(p.enabled) }));
  return rows(
    'SELECT DISTINCT applicant AS idmsName, applicant AS displayName, 1 AS enabled FROM kd_claims_idms WHERE applicant IS NOT NULL ORDER BY applicant'
  );
}
const resultCodes = {
  agreed: 2, preparing: 6, prepFinished: 7, partialSupp: 9,
  totalSupp: 11, returned: 1, rejected: 3,
};
function counts(r = {}) {
  const breakdown = Object.fromEntries(
    [...Object.keys(resultCodes), 'noResult'].map(k => [k, Number(r[k] || 0)])
  );
  const total = Number(r.total || 0);
  const approved = Number(r.approved || 0);
  const totalPrice = Number(r.totalPrice || 0);
  const approvedPrice = Number(r.approvedPrice || 0);
  return {
    total, approved,
    approvalRate: total ? Math.round(1000 * approved / total) / 10 : 0,
    breakdown, totalPrice, approvedPrice,
    financePercent: totalPrice ? Math.round(1000 * approvedPrice / totalPrice) / 10 : 0,
  };
}
function sum(list) {
  const result = {};
  for (const item of list) {
    for (const [key, value] of Object.entries({
      ...item.breakdown, total: item.total, approved: item.approved,
      totalPrice: item.totalPrice, approvedPrice: item.approvedPrice,
    })) result[key] = (result[key] || 0) + Number(value || 0);
  }
  return counts(result);
}
function dateWhere(q, prefix = 'c') {
  const { where, params } = period(q);
  return { where: where.map(x => x.replaceAll('c.', prefix + '.')), params };
}
async function summary(q = {}) {
  const { where, params } = period(q);
  const columns = Object.entries(resultCodes).map(
    ([name, code]) => 'COUNT(CASE WHEN c.process_result = ' + code + ' THEN 1 END) AS ' + name
  );
  const list = await rows(
    \`SELECT c.applicant, COUNT(*) AS total,
      SUM(c.approved = 1) AS approved,
      \${columns.join(', ')},
      COUNT(CASE WHEN c.process_result IS NULL THEN 1 END) AS noResult,
      COALESCE(SUM(c.labor_hour_price),0) AS totalPrice,
      COALESCE(SUM(CASE WHEN c.approved=1 THEN c.labor_hour_price ELSE 0 END),0) AS approvedPrice
     FROM kd_claims_idms c \${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     GROUP BY c.applicant ORDER BY total DESC, c.applicant\`,
    params
  );
  const allApplicants = list.map(r => ({ applicant: r.applicant, ...counts(r) }));
  const tracked = await people();
  const byName = new Map(allApplicants.map(r => [r.applicant, r]));
  const selected = tracked.filter(p => p.enabled).map(p => ({
    ...p, ...(byName.get(p.idmsName) || counts()),
  }));
  const names = new Set(tracked.map(p => p.idmsName));
  return {
    people: selected, totals: sum(selected),
    others: sum(allApplicants.filter(r => !names.has(r.applicant))),
    allApplicants, from: q.from || null, to: q.to || null,
    periodLabel: q.from || q.to ? [q.from || '…', q.to || '…'].join(' — ') : 'всё время',
  };
}
function analyticsWhere(q = {}, trackedNames = []) {
  const { where, params } = period(q);
  if (q.employee === 'TRACKED') {
    if (trackedNames.length) { where.push('c.applicant IN (?)'); params.push(trackedNames); }
    else where.push('1=0');
  } else if (q.employee && q.employee !== 'ALL') {
    where.push('c.applicant = ?'); params.push(q.employee);
  }
  if (q.processResult && q.processResult !== 'ALL') {
    if (q.processResult === 'none') where.push('c.process_result IS NULL');
    else { where.push('c.process_result = ?'); params.push(Number(q.processResult)); }
  }
  if (q.model && q.model !== 'ALL') { where.push('c.model_code = ?'); params.push(q.model); }
  return { clause: where.length ? ' WHERE ' + where.join(' AND ') : '', params };
}
async function analytics(q = {}) {
  const staff = await people();
  const trackedNames = staff.filter(p => p.enabled).map(p => p.idmsName);
  const { clause, params } = analyticsWhere(q, trackedNames);
  const aggregate = \`COUNT(*) AS total,
    SUM(c.approved=1) AS approved,
    COUNT(CASE WHEN c.process_result=1 THEN 1 END) AS returned,
    COUNT(CASE WHEN c.process_result=3 THEN 1 END) AS rejected,
    COUNT(CASE WHEN c.process_result IS NULL THEN 1 END) AS noResult,
    COALESCE(SUM(c.labor_hour_price),0) AS totalPrice,
    COALESCE(SUM(CASE WHEN c.approved=1 THEN c.labor_hour_price ELSE 0 END),0) AS approvedPrice\`;
  const [totalsRows, employeeRows, processRows, modelRows, dayRows, monthRows, weekRows, dayProcessRows] = await Promise.all([
    rows(\`SELECT \${aggregate} FROM kd_claims_idms c\${clause}\`, params),
    rows(\`SELECT c.applicant, \${aggregate} FROM kd_claims_idms c\${clause} GROUP BY c.applicant ORDER BY total DESC, c.applicant\`, params),
    rows(\`SELECT c.process_result AS processResult, \${aggregate} FROM kd_claims_idms c\${clause} GROUP BY c.process_result\`, params),
    rows(\`SELECT c.model_code AS modelCode, \${aggregate} FROM kd_claims_idms c\${clause} GROUP BY c.model_code ORDER BY total DESC\`, params),
    rows(\`SELECT DATE_FORMAT(c.claim_date,'%Y-%m-%d') AS date, \${aggregate} FROM kd_claims_idms c\${clause} GROUP BY c.claim_date ORDER BY c.claim_date\`, params),
    rows(\`SELECT DATE_FORMAT(c.claim_date,'%Y-%m') AS month, \${aggregate} FROM kd_claims_idms c\${clause} GROUP BY DATE_FORMAT(c.claim_date,'%Y-%m') ORDER BY month\`, params),
    rows(\`SELECT DATE_FORMAT(DATE_SUB(c.claim_date, INTERVAL WEEKDAY(c.claim_date) DAY),'%Y-%m-%d') AS weekStart, \${aggregate} FROM kd_claims_idms c\${clause} GROUP BY weekStart ORDER BY weekStart\`, params),
    rows(\`SELECT DATE_FORMAT(c.claim_date,'%Y-%m-%d') AS date, c.process_result AS processResult, COUNT(*) AS total FROM kd_claims_idms c\${clause} GROUP BY c.claim_date,c.process_result ORDER BY c.claim_date\`, params),
  ]);
  const totals = counts(totalsRows[0] || {});
  const enrich = r => ({
    ...r, ...counts(r),
    totalPrice: Number(r.totalPrice || 0),
    approvedPrice: Number(r.approvedPrice || 0),
    financePercent: counts(r).financePercent,
  });
  const point = r => ({
    ...r, total: Number(r.total || 0), approved: Number(r.approved || 0),
    returned: Number(r.returned || 0), rejected: Number(r.rejected || 0),
    noResult: Number(r.noResult || 0), totalPrice: Number(r.totalPrice || 0),
    approvedPrice: Number(r.approvedPrice || 0),
  });
  const employeeMap = new Map(employeeRows.map(r => [r.applicant, r]));
  const employees = (q.employee === 'ALL'
    ? employeeRows
    : q.employee === 'TRACKED'
      ? trackedNames.map(name => ({ applicant: name, ...(employeeMap.get(name) || {}) }))
      : employeeRows
  ).map(r => ({ ...r, ...counts(r) }));
  const processes = processRows.map(r => ({
    ...r, processResult: r.processResult == null ? null : Number(r.processResult), ...counts(r),
  }));
  const models = modelRows.map(r => ({ ...r, ...counts(r) }));
  return {
    totals, employees, processes, models,
    days: dayRows.map(point), months: monthRows.map(point), weeks: weekRows.map(point),
    dayProcess: dayProcessRows.map(r => ({
      date: r.date, processResult: r.processResult == null ? null : Number(r.processResult),
      total: Number(r.total || 0),
    })),
  };
}
const sortKeys = new Set([
  'claim_date','application_no','applicant','model_code','part_no','quantity',
  'process_result','status','claim_status','approved','create_time','labor_hour_price',
]);
async function claims(q = {}) {
  const { where, params } = period(q);
  for (const [key, col] of Object.entries({
    applicant: 'applicant', workflowStatus: 'status',
    claimStatus: 'claim_status', processResult: 'process_result',
    model: 'model_code',
  })) {
    if (q[key] == null || q[key] === '') continue;
    if (key === 'processResult' && q[key] === 'none') where.push('c.process_result IS NULL');
    else { where.push('c.' + col + ' = ?'); params.push(q[key]); }
  }
  if (q.q) {
    where.push('(c.application_no LIKE ? OR c.part_no LIKE ? OR c.part_name LIKE ? OR c.description LIKE ? OR c.applicant LIKE ? OR c.model_code LIKE ?)');
    params.push(...Array(6).fill('%' + q.q + '%'));
  }
  const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const sort = sortKeys.has(q.sort) ? q.sort : 'claim_date';
  const dir = q.dir === 'asc' ? 'ASC' : 'DESC';
  const limit = Math.min(500, Math.max(1, parseInt(q.limit, 10) || 50));
  const offset = Math.max(0, parseInt(q.offset, 10) || 0);
  const [{ total }] = await rows('SELECT COUNT(*) AS total FROM kd_claims_idms c' + clause, params);
  const list = await rows(
    \`SELECT c.claim_id AS claimId,c.application_no AS applicationNo,c.applicant,
      c.claim_date AS claimDate,c.create_time AS createTime,c.claim_status AS claimStatus,
      c.status,c.process_result AS processResult,c.approved,c.quantity,c.model_code AS modelCode,
      c.part_no AS partNo,c.part_name AS partName,c.description,
      c.labor_hour_price AS laborHourPrice,c.labor_hour_price_list AS laborHourPriceList
     FROM kd_claims_idms c\${clause}
     ORDER BY c.\${sort} \${dir},c.application_no \${dir},c.claim_id \${dir} LIMIT ? OFFSET ?\`,
    [...params, limit, offset]
  );
  const ids = list.map(r => r.claimId).filter(Boolean);
  const files = ids.length ? await rows(
    'SELECT claim_id AS claimId,file_id AS fileId,file_name AS fileName,kind,size_bytes AS sizeBytes FROM kd_claim_attachments_idms WHERE claim_id IN (?) ORDER BY file_name,file_id',
    [ids]
  ) : [];
  return {
    total: Number(total), sort, dir: dir.toLowerCase(),
    rows: list.map(r => ({
      ...r, approved: Boolean(r.approved),
      createTime: utc(r.createTime),
      laborHourPrice: Number(r.laborHourPrice || 0),
      laborHourPriceList: Number(r.laborHourPriceList || 0),
      attachments: files.filter(f => f.claimId === r.claimId),
    })),
  };
}
const utc = date => date ? String(date).replace(' ', 'T') + 'Z' : null;
async function runs(limit = 25) {
  const list = await rows(
    \`SELECT id,started_at AS startedAt,finished_at AS finishedAt,status,
      trigger_type AS \` + '\`trigger\`' + \`,message,total_fetched AS totalFetched,
      new_claims AS newClaims,updated_claims AS updatedClaims,duration_ms AS durationMs
     FROM collect_runs_idms ORDER BY id DESC LIMIT ?\`,
    [Math.min(200, Math.max(1, parseInt(limit, 10) || 25))]
  );
  return list.map(r => ({ ...r, startedAt: utc(r.startedAt), finishedAt: utc(r.finishedAt) }));
}
async function settings() {
  const list = await rows('SELECT k,v FROM analytics_settings_idms');
  return Object.fromEntries(list.map(r => [r.k, r.v]));
}
async function saveSettings(obj) {
  const entries = Object.entries(obj);
  if (!entries.length) return;
  await rows(
    'INSERT INTO analytics_settings_idms (k,v) VALUES ? ON DUPLICATE KEY UPDATE v=VALUES(v)',
    [entries.map(([k,v]) => [k, String(v)])]
  );
}
module.exports = {
  database, rows, bad, people, summary, analytics, claims, runs, settings, saveSettings,
};
