'use strict';
const { app } = require('../app');
const db = require('../services/idms/analytics');
const schedule = require('../services/idms/schedule');
const attachments = require('../services/idms/attachments');

function endpoint(method, path, handler) {
  app[method]('/api/idms/' + path, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (Object.values(req.query).some((v) => typeof v !== 'string' || v.length > 512))
        throw db.bad('Некорректный параметр');
      const result = await handler(req, res);
      if (result !== undefined) res.json(result);
    } catch (e) {
      if (!res.headersSent)
        res
          .status(e.httpStatus || 503)
          .json({
            error: e.httpStatus
              ? e.message
              : 'Данные IDMS временно недоступны. Проверьте локальную базу и таблицы IDMS.',
          });
    }
  });
}
endpoint('get', 'summary', (req) => db.summary(req.query));
endpoint('get', 'people', async () => ({ people: await db.people() }));
endpoint('get', 'claims', (req) => db.claims(req.query));
endpoint('get', 'runs', async (req) => ({ rows: await db.runs(req.query.limit) }));
endpoint('get', 'schedule', async () => schedule.describe(await db.settings()));
endpoint('put', 'schedule', (req) => schedule.save(req.body || {}));
endpoint('get', 'status', async () => {
  const [lastRun] = await db.runs(1);
  const [count] = await db.rows('SELECT COUNT(*) AS claims FROM claims');
  return {
    ...count,
    serverTime: new Date(),
    schedule: schedule.describe(await db.settings()),
    lastRun,
    running: schedule.isRunning() || lastRun?.status === 'running',
  };
});
endpoint('post', 'run', async (_req, res) => {
  const [lock] = await db.rows(
    "SELECT IS_FREE_LOCK(SHA2(CONCAT(DATABASE(),'.idms.collect'),256)) AS available",
  );
  if (!lock.available || !schedule.trigger()) res.status(409).json({ error: 'Сбор уже выполняется' });
  else return { started: true };
});
endpoint('get', 'attachments/status', attachments.status);
endpoint('post', 'attachments/sync', async (_req, res) => {
  if (!(await attachments.trigger())) res.status(409).json({ error: 'Сбор вложений уже выполняется' });
  else return { started: true };
});
endpoint('get', 'attachments/download', async (req, res) => {
  const { file, name } = await attachments.download(req.query.fileId);
  await new Promise((resolve, reject) => res.download(file, name, (e) => (e ? reject(e) : resolve())));
});
endpoint('get', 'report', async (req, res) => {
  const data = await db.summary(req.query);
  const [last] = await db.runs(1);
  const labels = {
    agreed: 'Согласовано',
    preparing: 'В подготовке',
    prepFinished: 'Подготовка завершена',
    partialSupp: 'Частичная допоставка',
    totalSupp: 'Полная допоставка',
    returned: 'На доработке',
    rejected: 'Отклонено',
    noResult: 'Без результата',
  };
  const lines = [
    'IDMS · Отчёт о рекламациях',
    data.periodLabel,
    'Источник: IDMS',
    'Последняя синхронизация: ' + (last?.startedAt || '—'),
    'Всего заявок за период: ' + data.allApplicants.reduce((n, r) => n + r.total, 0),
  ];
  for (const p of [
    ...data.people,
    { displayName: 'Итого по сотрудникам', ...data.totals },
    { displayName: 'Другие заявители', ...data.others },
  ]) {
    lines.push(
      '',
      p.displayName,
      'Занесено: ' + p.total,
      'Одобрено: ' + p.approved + ' (' + p.approvalRate + '%)',
    );
    for (const [k, label] of Object.entries(labels)) lines.push(label + ': ' + p.breakdown[k]);
  }
  if (req.query.download === '1')
    res.attachment('IDMS-report-' + new Date().toISOString().slice(0, 10) + '.txt');
  res.type('text/plain').send('\uFEFF' + lines.join('\r\n') + '\r\n');
});
