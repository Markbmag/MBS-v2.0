'use strict';

const path = require('node:path');

async function run(trigger) {
  const { collect } = require('../services/idms/store');
  const result = await collect(trigger);
  console.info(`[IDMS] Получено ${result.total}, добавлено ${result.added}, обновлено ${result.updated}`);
}

function start() {
  if (process.env.IDMS_ENABLED !== '1') return;
  const cron = require('node-cron');
  const schedule = process.env.IDMS_CRON || '0 2 * * *';
  if (!cron.validate(schedule)) {
    console.error('[IDMS] Некорректное расписание IDMS_CRON');
    return;
  }
  const { poll } = require('../services/idms/schedule');
  const tick = mode => poll(mode).catch(e => console.error('[IDMS] Расписание:', e.code || e.message));
  cron.schedule(schedule, () => tick(true), { noOverlap: true });
  cron.schedule('* * * * *', () => tick(false), { noOverlap: true });
}

if (require.main === module) {
  require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
  run('manual').catch(e => { console.error('[IDMS]', e.message); process.exitCode = 1; });
}

module.exports = { start };
