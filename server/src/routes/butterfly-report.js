const { app } = require('../app');
const { pool, notesPool } = require('../db');
const { BRIGADE_PASSWORD } = require('../config/passwords');

const MODEL = 'JELAND J6';
const LIMIT = 20000;
const parts = new Map(Object.entries({
  'front-bumper': 'Бампер передний', 'side-left': 'Боковина L', 'side-right': 'Боковина R',
  'front-fender-left': 'Крыло переднее L', 'front-fender-right': 'Крыло переднее R',
  'front-door-left': 'Дверь FL', 'front-door-right': 'Дверь FR',
  'rear-door-left': 'Дверь RL', 'rear-door-right': 'Дверь RR',
  hood: 'Капот', roof: 'Крыша', 'trunk-lid': 'Крышка багажника',
}));

// CP7 assigns each Moscow wall-clock minute to one crew. The shift date rolls over at 01:31.
const minutes = '(HOUR(d.CREATION_TIME) * 60 + MINUTE(d.CREATION_TIME))';
const shiftDay = 'DATE(DATE_SUB(d.CREATION_TIME, INTERVAL 91 MINUTE))';
const shift = `CASE WHEN d.CREATION_TIME IS NULL THEN NULL
  WHEN ${minutes} BETWEEN 91 AND 469 THEN 'C'
  WHEN (MOD(WEEKOFYEAR(${shiftDay}), 2) = 1) = (${minutes} BETWEEN 470 AND 1000) THEN 'A'
  ELSE 'B' END`;

let sourceFields;
async function getSourceFields() {
  if (sourceFields) return sourceFields;
  const [columns] = await pool.query('SHOW COLUMNS FROM at_qm_defect_info');
  const names = new Set(columns.map(c => c.Field.toUpperCase()));
  const coord = ['PROBLEM_COORDINATE', 'PROBLEM COORDINATE'].find(name => names.has(name));
  if (!coord) throw new Error('Missing defect coordinate column');
  sourceFields = { coord, category: names.has('CLASS') };
  return sourceFields;
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(value + 'T00:00:00Z');
  return Number.isFinite(day.valueOf()) && day.toISOString().startsWith(value);
}

app.get('/api/butterfly-report/data', async (req, res) => {
  const q = req.query;
  if (Object.values(q).some(v => typeof v !== 'string' || v.length > 250)
      || [q.dateFrom, q.dateTo].some(v => v && !validDate(v))
      || (q.dateFrom && q.dateTo && q.dateFrom > q.dateTo)
      || (q.shift && !['A', 'B', 'C'].includes(q.shift))) {
    return res.status(400).json({ message: 'Проверьте значения фильтров и границы периода.' });
  }
  try {
    const { coord, category } = await getSourceFields();
    if (q.category && !category) return res.status(400).json({ message: 'В источнике нет поля категории.' });
    const where = ['d.PART_NAME IS NOT NULL', "TRIM(d.PART_NAME) <> ''"];
    const params = [];
    function filter(sql, value) {
      if (value) { where.push(sql); params.push(value); }
    }
    filter('d.CLASS = ?', q.category);
    filter('LOCATE(?, d.VIN) > 0', q.vin);
    filter('d.POST_NAME = ?', q.post);
    filter('d.PART_NAME = ?', q.part);
    filter('d.PROBLEM_TYPE = ?', q.defect);
    filter('d.CHECK_POINT = ?', q.checkpoint);
    filter('d.CREATION_TIME >= ?', q.dateFrom && q.dateFrom + ' 01:31:00');
    filter('d.CREATION_TIME < DATE_ADD(?, INTERVAL 1 DAY)', q.dateTo && q.dateTo + ' 01:31:00');
    filter(`(${shift}) = ?`, q.shift);
    // Multiple orders for one VIN must not multiply defects. A conflicting model stays unknown.
    const modelSql = `(SELECT IF(MIN(wo.MODEL) = MAX(wo.MODEL), MAX(wo.MODEL), NULL)
                        FROM work_order wo WHERE wo.VIN = d.VIN)`;
    const sql = `SELECT d.VIN, d.PART_NAME, d.PROBLEM_TYPE, d.PROBLEM_DESCRIPTION,
      d.\`${coord}\` AS PROBLEM_COORDINATE, d.POST_NAME, d.CHECK_POINT, d.CREATION_TIME,
      ${category ? 'd.CLASS' : 'NULL'} AS CLASS, ${modelSql} AS MODEL, ${shift} AS SHIFT, ${shiftDay} AS SHIFT_DATE
      FROM at_qm_defect_info d WHERE ${where.join(' AND ')}
      ${q.model ? 'HAVING MODEL = ?' : ''}
      ORDER BY d.CREATION_TIME DESC LIMIT ${LIMIT + 1}`;
    if (q.model) params.push(q.model);
    const [rows] = await pool.query(sql, params);
    if (rows.length > LIMIT) {
      return res.status(422).json({ message: 'Найдено больше 20 000 дефектов. Сократите период или уточните фильтры.' });
    }
    return res.json({ rows, categoryAvailable: category });
  } catch (err) {
    console.error('[Butterfly] defect query:', err.code || err.message);
    return res.status(503).json({ message: 'Не удалось прочитать дефекты из IoT. Проверьте подключение и структуру источника.' });
  }
});

app.get('/api/butterfly-report/config', async (_req, res) => {
  try {
    const [rows] = await notesPool.query(
      'SELECT PART_ID, GRID_ROWS, GRID_COLUMNS FROM butterfly_grid_config WHERE MODEL = ?', [MODEL]);
    const configs = {};
    for (const { PART_ID, GRID_ROWS, GRID_COLUMNS } of rows) {
      if (parts.has(PART_ID) && validGrid(GRID_ROWS, GRID_COLUMNS)) {
        configs[PART_ID] = { rows: GRID_ROWS, columns: GRID_COLUMNS };
      }
    }
    res.json(configs);
  } catch (err) {
    console.error('[Butterfly] grid read:', err.code || err.message);
    res.status(503).json({ message: 'Общие настройки сеток недоступны. Показана заводская разметка JELAND J6.' });
  }
});

function validGrid(rows, columns) {
  return Number.isInteger(rows) && rows >= 1 && rows <= 40
    && Number.isInteger(columns) && columns >= 1 && columns <= 26;
}

app.put('/api/butterfly-report/config', async (req, res) => {
  const { password, partId, rows, columns } = req.body || {};
  if (password !== BRIGADE_PASSWORD) return res.status(403).json({ message: 'Неверный пароль.' });
  if (!parts.has(partId) || !validGrid(rows, columns)) {
    return res.status(400).json({ message: 'Допустимы 1–26 столбцов и 1–40 строк.' });
  }
  try {
    await notesPool.query(`INSERT INTO butterfly_grid_config (MODEL, PART_ID, PART_NAME, GRID_COLUMNS, GRID_ROWS)
      VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE GRID_COLUMNS = ?, GRID_ROWS = ?`,
      [MODEL, partId, parts.get(partId), columns, rows, columns, rows]);
    res.json({ rows, columns });
  } catch (err) {
    console.error('[Butterfly] grid save:', err.code || err.message);
    res.status(503).json({ message: 'Не удалось сохранить сетку в локальной базе MBS.' });
  }
});
