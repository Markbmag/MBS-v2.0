'use strict';

const { fetchClaims } = require('./source');

const fields = [
  'claim_id','application_no','applicant','create_time','claim_date','claim_status',
  'status','process_result','approved','quantity','labor_hour_price',
  'labor_hour_price_list','hour_details_json','model_code','part_no','part_name',
  'application_dep','claim_part_type','business_type','brand_code','description','raw_json',
];
const upsert = `INSERT INTO kd_claims_idms (${fields.join(', ')}, first_seen, last_seen)
  VALUES (${fields.map(() => '?').join(', ')}, UTC_TIMESTAMP(), UTC_TIMESTAMP())
  ON DUPLICATE KEY UPDATE ${fields.slice(1).map(f => `${f}=VALUES(${f})`).join(', ')},
    last_seen=UTC_TIMESTAMP()`;

function utcTimestamp(value) {
  if (!value) return null;
  let iso = String(value).trim().replace(' ', 'T');
  if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += 'Z';
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) throw new Error('Некорректная дата заявки IDMS');
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function claimValues(c) {
  const created = utcTimestamp(c.createTime);
  const hours = Array.isArray(c.hourDetails) ? c.hourDetails : [];
  const { hourDetails, laborHourPrice, laborHourPriceList, ...rawClaim } = c;
  return [
    c.id, c.code, c.creatorName, created, created?.slice(0, 10),
    c.claimStatus, c.status, c.processResult,
    [2,6,7,9,11].includes(Number(c.processResult)) ? 1 : 0,
    c.quantity, Number(c.laborHourPrice) || 0,
    Number(c.laborHourPriceList) || 0, JSON.stringify(hours),
    c.productCategoryCode, c.partCodeAfter, c.partName, c.applicationDep,
    c.claimPartType, c.businessType, c.brandCode, c.description,
    JSON.stringify(rawClaim),
  ].map(value => value ?? null);
}

function errorMessage(error) {
  return error.sqlState || error.errno
    ? `MySQL: ${error.code || error.errno}`
    : error.message;
}

async function collect(trigger = 'manual', read = fetchClaims) {
  const { notesPool } = require('../../db');
  if (!process.env.NOTES_NAME) throw new Error('Задайте NOTES_NAME для базы MBS');
  const conn = await notesPool.getConnection();
  const started = Date.now();
  let runId;
  try {
    const [[{ acquired }]] = await conn.query(
      "SELECT GET_LOCK(SHA2(CONCAT(DATABASE(), '.idms.collect'), 256), 0) AS acquired"
    );
    if (acquired !== 1) throw new Error('Не удалось получить блокировку сбора IDMS (возможно, сбор уже идёт)');
    await conn.query("UPDATE collect_runs_idms SET status='error', finished_at=UTC_TIMESTAMP(), message='Прервано' WHERE status='running' AND message='MBS IDMS'");
    const [run] = await conn.execute(
      "INSERT INTO collect_runs_idms (started_at, status, trigger_type, message) VALUES (UTC_TIMESTAMP(), 'running', ?, 'MBS IDMS')",
      [trigger]
    );
    runId = run.insertId;
    const claims = await read();
    await conn.beginTransaction();
    let updated = 0;
    for (let start = 0; start < claims.length; start += 250) {
      const batch = claims.slice(start, start + 250);
      const [existing] = await conn.query(
        'SELECT claim_id FROM kd_claims_idms WHERE claim_id IN (?)',
        [batch.map(c => c.id)]
      );
      updated += existing.length;
      for (const claim of batch) await conn.execute(upsert, claimValues(claim));
    }
    const result = { total: claims.length, added: claims.length - updated, updated };
    await conn.execute(
      `UPDATE collect_runs_idms SET status='ok', finished_at=UTC_TIMESTAMP(), message=NULL,
        total_fetched=?, new_claims=?, updated_claims=?, duration_ms=? WHERE id=?`,
      [result.total, result.added, updated, Date.now() - started, runId]
    );
    await conn.commit();
    return result;
  } catch (error) {
    if (runId) {
      await conn.rollback();
      await conn.execute(
        `UPDATE collect_runs_idms SET status='error', finished_at=UTC_TIMESTAMP(),
          duration_ms=?, message=? WHERE id=? AND status='running'`,
        [Date.now() - started, errorMessage(error), runId]
      );
    }
    throw new Error(errorMessage(error));
  } finally {
    try {
      await conn.query("SELECT RELEASE_LOCK(SHA2(CONCAT(DATABASE(), '.idms.collect'), 256))");
    } finally {
      conn.release();
    }
  }
}

module.exports = { collect, claimValues, utcTimestamp };
