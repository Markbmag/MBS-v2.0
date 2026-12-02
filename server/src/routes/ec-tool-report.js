const { app } = require('../app');
const { mesPool, pool } = require('../db');

function getLocalDateString(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// ======================================================================
// ХЕЛПЕР: Расчет ISO-недели
// ======================================================================
function getWeekNumberForDate(date) {
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  const dayNum = d.getDay() || 7;
  d.setDate(d.getDate() + 4 - dayNum);
  const yearStart = new Date(d.getFullYear(), 0, 1);
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

// ======================================================================
// ЭНДПОИНТ: EC Tool Report (Гайковёрты)
// ======================================================================
app.get('/api/ec-tool-report', async (req, res) => {
  try {
    const { period = 'all', count = 3, fromDate, toDate } = req.query;
    const limit = parseInt(count, 10) || 3;

    // Опорная дата — последняя запись в базе (защита от расхождения часов сервера)
    let now;
    if (fromDate) {
      now = new Date(fromDate);
    } else {
      const [maxRow] = await pool.query(
        `SELECT MAX(CREATION_TIME) AS max_d FROM at_qm_defect_info`
      );
      now = maxRow[0].max_d ? new Date(maxRow[0].max_d) : new Date();
    }

    // ------------------------------------------------------------------
    // ОКНО ДАННЫХ
    // ИСПРАВЛЕНО: раньше без ручных дат окно было ВСЕГДА «3 месяца назад
    // → сейчас» независимо от period/count — поэтому парето (pieData)
    // и топ-3 не реагировали на фильтр «14 дней» / «4 недели» и т.д.
    // Теперь окно строго соответствует выбранному фильтру.
    // ------------------------------------------------------------------
    let globalStart, globalEnd;
    if (fromDate && toDate) {
      globalStart = fromDate;
      globalEnd = toDate;
    } else {
      let startDate;
      if (period === 'day') {
        startDate = new Date(now);
        startDate.setDate(now.getDate() - (limit - 1));
      } else if (period === 'week') {
        const dow = now.getDay();
        const monday = new Date(now);
        monday.setDate(now.getDate() - (dow === 0 ? 6 : dow - 1) - (limit - 1) * 7);
        startDate = monday;
      } else {
        // month: limit месяцев включая текущий; all: 3 месяца включая текущий
        // (раньше all начинался на месяц РАНЬШЕ первого столбца графика)
        const monthsBack = period === 'all' ? 2 : limit - 1;
        startDate = new Date(now.getFullYear(), now.getMonth() - monthsBack, 1);
      }

      // Тёмная таблица на фронте всегда показывает прошлую + текущую неделю —
      // окно обязано их покрывать, иначе таблица опустеет при коротких фильтрах
      const dow = now.getDay();
      const prevMonday = new Date(now);
      prevMonday.setDate(now.getDate() - (dow === 0 ? 6 : dow - 1) - 7);
      if (prevMonday < startDate) startDate = prevMonday;

      globalStart = getLocalDateString(startDate);
      globalEnd = getLocalDateString(now);
    }

    // Данные в PROBLEM_DESCRIPTION, дата — datetime без STR_TO_DATE
    const [defects] = await pool.query(`
      SELECT
        VIN,
        CONCAT(PART_NAME, ' ', PROBLEM_DESCRIPTION) AS MPP,
        PART_NAME,
        PROBLEM_DESCRIPTION AS TOOL,
        DATE_FORMAT(CREATION_TIME, '%Y-%m-%d') AS CREATION_TIME,
        1 AS DEFECTS_COUNT
      FROM at_qm_defect_info
      WHERE PROBLEM_DESCRIPTION LIKE '%-EC-%'
        AND CREATION_TIME >= ?
        AND CREATION_TIME < DATE_ADD(?, INTERVAL 1 DAY)
    `, [`${globalStart} 00:00:00`, globalEnd]);

    console.log(`[EC-Tool] Период ${globalStart}..${globalEnd} (${period} x${limit}), найдено дефектов: ${defects.length}`);

    // CP72 для DPU
    const [cp72Rows] = await mesPool.query(`
      SELECT VIN, DATE_FORMAT(MIN(scan_time), '%Y-%m-%d') AS cp72_date
      FROM ti_mes_movement
      WHERE uloc_no = 'CP72' AND is_deleted = 0
        AND scan_time >= ? AND scan_time < DATE_ADD(?, INTERVAL 1 DAY)
      GROUP BY VIN
    `, [`${globalStart} 00:00:00`, globalEnd]);

    const carsByDate = {};
    cp72Rows.forEach(r => {
      if (r.cp72_date) carsByDate[r.cp72_date] = (carsByDate[r.cp72_date] || 0) + 1;
    });

    // Топ-3 инструмента — группируем по PROBLEM_DESCRIPTION
    // (теперь — строго внутри окна выбранного фильтра)
    const toolMap = {};
    defects.forEach(d => { toolMap[d.TOOL] = (toolMap[d.TOOL] || 0) + 1; });
    const sortedTools = Object.keys(toolMap).sort((a, b) => toolMap[b] - toolMap[a]);
    const top3Tools = sortedTools.slice(0, 3);
    const pieData = sortedTools.map(name => ({ name, value: toolMap[name] }));

    // Периоды
    const monthNames = ['Янв','Фев','Мар','Апр','Май','Июн','Июл','Авг','Сен','Окт','Ноя','Дек'];
    const periods = [];
    if (period === 'all' && (!fromDate || !toDate)) {
      for (let i = 2; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0');
        const lastDay = new Date(y, d.getMonth() + 1, 0).getDate();
        periods.push({ type: 'month', label: `${monthNames[d.getMonth()]} ${y}`, start: `${y}-${m}-01`, end: `${y}-${m}-${String(lastDay).padStart(2, '0')}` });
      }
      const dayOfWeek = now.getDay();
      const monday = new Date(now);
      monday.setDate(now.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
      for (let i = 3; i >= 0; i--) {
        const start = new Date(monday); start.setDate(monday.getDate() - i * 7);
        const end = new Date(start); end.setDate(start.getDate() + 6);
        periods.push({ type: 'week', label: `W${getWeekNumberForDate(start)}`, start: getLocalDateString(start), end: getLocalDateString(end) });
      }
      for (let i = 13; i >= 0; i--) {
        const d = new Date(now); d.setDate(now.getDate() - i);
        const ds = getLocalDateString(d);
        periods.push({ type: 'day', label: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`, start: ds, end: ds });
      }
    } else {
      const baseDate = fromDate ? new Date(fromDate) : now;
      if (period === 'day') {
        for (let i = limit - 1; i >= 0; i--) {
          const d = new Date(baseDate); d.setDate(baseDate.getDate() - i);
          const ds = getLocalDateString(d);
          periods.push({ type: 'day', label: `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`, start: ds, end: ds });
        }
      } else if (period === 'week') {
        const dayOfWeek = baseDate.getDay();
        const monday = new Date(baseDate);
        monday.setDate(baseDate.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
        for (let i = limit - 1; i >= 0; i--) {
          const start = new Date(monday); start.setDate(monday.getDate() - i * 7);
          const end = new Date(start); end.setDate(start.getDate() + 6);
          periods.push({ type: 'week', label: `W${getWeekNumberForDate(start)}`, start: getLocalDateString(start), end: getLocalDateString(end) });
        }
      } else if (period === 'month') {
        for (let i = limit - 1; i >= 0; i--) {
          const d = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
          const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, '0');
          const lastDay = new Date(y, d.getMonth() + 1, 0).getDate();
          periods.push({ type: 'month', label: `${monthNames[d.getMonth()]} ${y}`, start: `${y}-${m}-01`, end: `${y}-${m}-${String(lastDay).padStart(2, '0')}` });
        }
      }
    }

    // Машины за произвольный диапазон (YMD-строки сравниваются лексикографически)
    const carsInRange = (s, e) => {
      let sum = 0;
      for (const [d, c] of Object.entries(carsByDate)) {
        if (d >= s && d <= e) sum += c;
      }
      return sum;
    };

    // Агрегация для графиков
    // НОВОЕ: поле cars — машин за период точки. Фронт использует его для DPU
    // вместо парсинга подписей (надёжно для дней/недель/месяцев).
    const dataPoints = periods.map(p => {
      const inPeriod = defects.filter(d => d.CREATION_TIME >= p.start && d.CREATION_TIME <= p.end);
      const pt = {
        type: p.type, label: p.label,
        start: p.start, end: p.end, startDate: p.start, endDate: p.end,
        total: inPeriod.length,
        cars: carsInRange(p.start, p.end),
      };
      top3Tools.forEach(tool => {
        pt[tool] = inPeriod.filter(d => d.TOOL === tool).length;
      });
      return pt;
    });

    res.json({ dataPoints, pieData, top3Tools, defects, carsByDate });
  } catch (err) {
    console.error('Ошибка /api/ec-tool-report:', err.message);
    res.status(500).json({ error: err.message });
  }
});
