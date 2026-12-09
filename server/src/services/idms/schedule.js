'use strict';
const { settings, saveSettings, rows, bad } = require('./analytics');
const minutes = { minutes: 1, hours: 60, days: 1440, weeks: 10080 };
function nextTime(value, unit, now = Date.now()) {
  if (unit !== 'months') return now + minutes[unit] * value * 60000;
  const d = new Date(now),
    day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + value);
  const last = new Date(d);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  d.setUTCDate(Math.min(day, last.getUTCDate()));
  return d.getTime();
}
function describe(s) {
  return {
    enabled: process.env.IDMS_ENABLED === '1' && (s.schedule_enabled == null || s.schedule_enabled === '1'),
    cron: s.schedule_enabled == null ? process.env.IDMS_CRON || '0 2 * * *' : null,
    value: Number(s.interval_value) || 1,
    unit: s.interval_unit || 'days',
    nextRunAt: Number(s.next_run_at) || null,
  };
}
async function save(body) {
  const { value, unit, enabled } = body;
  if (
    typeof enabled !== 'boolean' ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 500000 ||
    ![...Object.keys(minutes), 'months'].includes(unit)
  )
    throw bad('Проверьте интервал расписания');
  if (enabled && process.env.IDMS_ENABLED !== '1')
    throw bad('Для автосбора задайте IDMS_ENABLED=1 и перезапустите сервер MBS.');
  const obj = {
    schedule_enabled: enabled ? '1' : '0',
    interval_value: value,
    interval_unit: unit,
    next_run_at: enabled ? nextTime(value, unit) : '',
  };
  await saveSettings(obj);
  return describe(obj);
}
let running = false;
function trigger(type = 'manual') {
  if (running) return false;
  running = true;
  require('./store')
    .collect(type)
    .catch((e) => console.error('[IDMS] Сбор:', e.message))
    .finally(() => {
      running = false;
    });
  return true;
}
async function poll(cronTick) {
  if (running) return;
  const s = await settings();
  if (s.schedule_enabled == null) {
    if (cronTick) trigger('schedule');
    return;
  }
  if (cronTick || s.schedule_enabled !== '1' || Number(s.next_run_at) > Date.now()) return;
  const next = nextTime(Number(s.interval_value) || 1, s.interval_unit || 'days');
  const result = await rows('UPDATE analytics_settings_idms SET v=? WHERE k=? AND v=?', [
    String(next),
    'next_run_at',
    s.next_run_at || '',
  ]);
  if (result.affectedRows) trigger('schedule');
}
module.exports = { describe, save, poll, trigger, isRunning: () => running, nextTime };
