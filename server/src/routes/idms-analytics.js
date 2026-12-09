'use strict';
const { app } = require('../app');
const db = require('../services/idms/analytics');

app.get('/api/idms/analytics', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    if (Object.values(req.query).some(v => typeof v !== 'string' || v.length > 512)) {
      throw db.bad('Некорректный параметр');
    }
    res.json(await db.analytics(req.query));
  } catch (error) {
    res.status(error.httpStatus || 503).json({
      error: error.httpStatus
        ? error.message
        : 'Данные аналитики IDMS временно недоступны. Проверьте таблицу kd_claims_idms в БД notes.',
    });
  }
});
