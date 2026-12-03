const { app } = require('../app');

let pool;
function analyticsPool() {
  if (!pool) {
    const mysql = require('mysql2/promise');
    pool = mysql.createPool({
      ...require('../config/notes-db'),
      connectionLimit: 2,
      waitForConnections: false,
      connectTimeout: 2500,
      idleTimeout: 30000,
      maxIdle: 1,
    });
  }
  return pool;
}

app.get('/api/idms/analytics', async (req, res) => {
  const period = req.query.period ?? '30';
  if (!['7', '30', 'all'].includes(period)) {
    return res.status(400).json({ error: 'Некорректный период' });
  }
  res.set('Cache-Control', 'no-store');
  let conn;
  try {
    conn = await analyticsPool().getConnection();
    const where = period === 'all' ? '' : 'WHERE claim_date >= DATE_SUB(UTC_DATE(), INTERVAL ? DAY) AND claim_date <= UTC_DATE()';
    const [rows] = await conn.query({
      sql: `SELECT /*+ MAX_EXECUTION_TIME(3000) */ applicant, COUNT(*) AS total,
        SUM(approved = 1) AS approved, COUNT(CASE WHEN process_result = 1 THEN 1 END) AS returned,
        COUNT(CASE WHEN process_result = 3 THEN 1 END) AS rejected
        FROM claims ${where} GROUP BY applicant ORDER BY total DESC, applicant`,
      timeout: 3500,
    }, period === 'all' ? [] : [Number(period) - 1]);
    const [runs] = await conn.query({
      sql: 'SELECT status, started_at, finished_at FROM collect_runs ORDER BY id DESC LIMIT 1',
      timeout: 2000,
    });
    res.json({
      applicants: rows.map(r => ({
        name: r.applicant, total: Number(r.total), approved: Number(r.approved),
        returned: Number(r.returned), rejected: Number(r.rejected),
      })),
      lastRun: runs[0] ?? null,
    });
  } catch {
    if (conn) { conn.destroy(); conn = null; }
    res.status(503).json({ error: 'Данные аналитики IDMS временно недоступны' });
  } finally {
    if (conn) conn.release();
  }
});
