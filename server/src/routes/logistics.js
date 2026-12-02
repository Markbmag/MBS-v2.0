const { app } = require('../app');
const { notesPool, pool } = require('../db');
const { getCache, setCache } = require('../lib/report-cache');

// ==========================================
// КЭШ для DRR Logistics (как в drr-by-shop)
// ==========================================
const drrLogisticsHistoryCache = new Map();


// ==========================================
// 1. ИСТОРИЯ DRR ЛОГИСТИКИ (ОПТИМИЗИРОВАННЫЙ)
// ==========================================
app.get('/api/drr-logistics-history', async (req, res) => {
  try {
    const { period = 'all', count, fromDate, toDate } = req.query;

    // === КЭШ: проверяем перед тяжёлыми запросами ===
    const cacheKey = `period=${period}&count=${count || ''}&from=${fromDate || ''}&to=${toDate || ''}`;
    const cached = getCache(drrLogisticsHistoryCache, cacheKey);
    if (cached) {
      console.log(`[DRR Logistics] Кэш: ${cacheKey}`);
      return res.json({ periods: cached, fromCache: true });
    }

    const [mappingRows] = await notesPool.query(
      "SELECT part_name, defect_type FROM part_defect_shop_mapping WHERE shop = 'LS'"
    );
    const mappingParams = mappingRows.flatMap(m => [String(m.part_name).trim(), String(m.defect_type).trim()]);
    let mappingCondition = '1 = 0';
    if (mappingRows.length > 0) {
      const conds = mappingRows.map(() => '(TRIM(PART_NAME) = ? AND TRIM(PROBLEM_TYPE) = ?)');
      mappingCondition = conds.join(' OR ');
    }

    // Логика периодов
    const getISOWeek = (date) => {
      const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
      const dayNum = d.getUTCDay() || 7;
      d.setUTCDate(d.getUTCDate() + 4 - dayNum);
      const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
      return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    };
    const formatDate = (date) => {
      const y = date.getFullYear();
      const m = String(date.getMonth() + 1).padStart(2, '0');
      const d = String(date.getDate()).padStart(2, '0');
      return `${y}-${m}-${d}`;
    };
    const pad = (num) => String(num).padStart(2, '0');

    const now = new Date();
    let periods = [];
    const typeOrder = { year: 0, month: 1, week: 2, day: 3 };

    if (period === 'all') {
      for (let i = 1; i >= 0; i--) {
        const y = now.getFullYear() - i;
        periods.push({ label: String(y), startDate: `${y}-01-01`, endDate: `${y}-12-31`, type: 'year' });
      }
      for (let i = 2; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const lastDay = new Date(y, d.getMonth() + 1, 0).getDate();
        const monthName = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
        periods.push({ label: `${monthName} ${y}`, startDate: `${y}-${m}-01`, endDate: `${y}-${m}-${lastDay}`, type: 'month' });
      }
      const dayOfWeek = now.getDay();
      const monday = new Date(now);
      monday.setDate(now.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
      for (let i = 3; i >= 0; i--) {
        const start = new Date(monday);
        start.setDate(monday.getDate() - i * 7);
        const end = new Date(start);
        end.setDate(start.getDate() + 6);
        periods.push({ label: `CW${getISOWeek(start)}`, startDate: formatDate(start), endDate: formatDate(end), type: 'week' });
      }
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now);
        d.setDate(now.getDate() - i);
        periods.push({ label: `${pad(d.getDate())}.${pad(d.getMonth()+1)}`, startDate: formatDate(d), endDate: formatDate(d), type: 'day' });
      }
    } else {
      if (fromDate && toDate && period !== 'all') {
        let from = new Date(fromDate + 'T00:00:00');
        let to = new Date(toDate + 'T00:00:00');
        if (from > to) [from, to] = [to, from];

        if (period === 'day') {
          for (let d = new Date(from); d <= to; d.setDate(d.getDate() + 1)) {
            const dateStr = formatDate(d);
            periods.push({ label: `${pad(d.getDate())}.${pad(d.getMonth()+1)}`, startDate: dateStr, endDate: dateStr, type: 'day' });
          }
        } else if (period === 'month') {
          let d = new Date(from.getFullYear(), from.getMonth(), 1);
          while (d <= to) {
            const y = d.getFullYear();
            const m = d.getMonth() + 1;
            const lastDay = new Date(y, m, 0).getDate();
            const monthName = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
            periods.push({ label: `${monthName} ${y}`, startDate: `${y}-${pad(m)}-01`, endDate: `${y}-${pad(m)}-${lastDay}`, type: 'month' });
            d.setMonth(d.getMonth() + 1);
          }
        } else if (period === 'week') {
          const day = from.getDay();
          const monday = new Date(from);
          monday.setDate(from.getDate() - (day === 0 ? 6 : day - 1));
          for (let start = new Date(monday); start <= to; start.setDate(start.getDate() + 7)) {
            const end = new Date(start);
            end.setDate(start.getDate() + 6);
            periods.push({ label: `CW${getISOWeek(start)}`, startDate: formatDate(start), endDate: formatDate(end), type: 'week' });
          }
        } else if (period === 'year') {
          for (let y = from.getFullYear(); y <= to.getFullYear(); y++) {
            periods.push({ label: String(y), startDate: `${y}-01-01`, endDate: `${y}-12-31`, type: 'year' });
          }
        }
      } else {
        const defaultCount = { year: 2, month: 3, week: 4, day: 14 }[period] || 7;
        const limit = parseInt(count, 10) || defaultCount;
        if (period === 'year') {
          for (let i = limit - 1; i >= 0; i--) {
            const y = now.getFullYear() - i;
            periods.push({ label: String(y), startDate: `${y}-01-01`, endDate: `${y}-12-31`, type: 'year' });
          }
        } else if (period === 'month') {
          for (let i = limit - 1; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
            const y = d.getFullYear();
            const m = String(d.getMonth() + 1).padStart(2, '0');
            const lastDay = new Date(y, d.getMonth() + 1, 0).getDate();
            const monthName = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getMonth()];
            periods.push({ label: `${monthName} ${y}`, startDate: `${y}-${m}-01`, endDate: `${y}-${m}-${lastDay}`, type: 'month' });
          }
        } else if (period === 'week') {
          const dayOfWeek = now.getDay();
          const monday = new Date(now);
          monday.setDate(now.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
          for (let i = limit - 1; i >= 0; i--) {
            const start = new Date(monday);
            start.setDate(monday.getDate() - i * 7);
            const end = new Date(start);
            end.setDate(start.getDate() + 6);
            periods.push({ label: `CW${getISOWeek(start)}`, startDate: formatDate(start), endDate: formatDate(end), type: 'week' });
          }
        } else if (period === 'day') {
          for (let i = limit - 1; i >= 0; i--) {
            const d = new Date(now);
            d.setDate(now.getDate() - i);
            periods.push({ label: `${pad(d.getDate())}.${pad(d.getMonth()+1)}`, startDate: formatDate(d), endDate: formatDate(d), type: 'day' });
          }
        }
      }
    }

    periods.sort((a, b) => typeOrder[a.type] - typeOrder[b.type] || a.startDate.localeCompare(b.startDate));

    const globalStart = periods[0].startDate;
    const globalEnd = periods[periods.length - 1].endDate;

    // ==========================================
    // ОПТИМИЗИРОВАННЫЕ SQL — агрегация в БД, а не в Node.js
    // ==========================================

    // 1. МАШИНЫ — сразу агрегируем по дате с моделями
    const [cp72Rows] = await pool.query(`
      SELECT
        DATE(a.CREATION_TIME) AS TRACK_DATE,
        a.VIN,
        MAX(wo.MODEL) AS MODEL
      FROM at_om_wiptrackinghistory a
      LEFT JOIN work_order wo ON wo.VIN = a.VIN
      WHERE a.WC_NAME IN ('CP72')
        AND DATE(a.CREATION_TIME) BETWEEN ? AND ?
      GROUP BY DATE(a.CREATION_TIME), a.VIN
    `, [globalStart, globalEnd]);

    // 2. ДЕФЕКТЫ — сразу получаем SET дефектных VIN по дате (агрегация в SQL)
    const [defectRows] = await pool.query(`
      SELECT DISTINCT VIN, DATE(CREATION_TIME) AS DEFECT_DATE
      FROM (
        SELECT VIN, PART_NAME, PROBLEM_TYPE, CREATION_TIME FROM at_biw_qm_defect_info WHERE DATE(CREATION_TIME) BETWEEN ? AND ?
        UNION ALL
        SELECT VIN, PART_NAME, PROBLEM_TYPE, CREATION_TIME FROM at_paint_qm_defect_info WHERE DATE(CREATION_TIME) BETWEEN ? AND ?
        UNION ALL
        SELECT VIN, PART_NAME, PROBLEM_TYPE, CREATION_TIME FROM at_qm_defect_info WHERE DATE(CREATION_TIME) BETWEEN ? AND ?
      ) d
      WHERE
        (
          (${mappingCondition})
        )
        OR
        (
          LOWER(TRIM(PROBLEM_TYPE)) LIKE '%отсутствие%'
        )
    `, [
      globalStart, globalEnd,
      globalStart, globalEnd,
      globalStart, globalEnd,
      ...mappingParams
    ]);

    // 3. Предварительная индексация данных для быстрого доступа по периодам
    // Вместо перебора всех строк для каждого периода — группируем один раз
    const carsByDate = new Map(); // date -> [{VIN, MODEL}]
    cp72Rows.forEach(r => {
      const date = r.TRACK_DATE instanceof Date
        ? formatDate(r.TRACK_DATE)
        : String(r.TRACK_DATE).substring(0, 10);
      if (!carsByDate.has(date)) carsByDate.set(date, []);
      carsByDate.get(date).push({ VIN: r.VIN, MODEL: r.MODEL || '-' });
    });

    const defectsByDate = new Map(); // date -> Set<VIN>
    defectRows.forEach(d => {
      const date = d.DEFECT_DATE instanceof Date
        ? formatDate(d.DEFECT_DATE)
        : String(d.DEFECT_DATE).substring(0, 10);
      if (!defectsByDate.has(date)) defectsByDate.set(date, new Set());
      defectsByDate.get(date).add(d.VIN);
    });

    // 4. Быстрый расчёт по периодам через предгруппированные данные
    const results = periods.map(p => {
      // Собираем все машины и дефектные VIN за период из предгруппированных данных
      const periodCars = new Set();
      const periodDefects = new Set();
      const models = {};

      // Итерируем только по датам в диапазоне периода
      for (const [date, cars] of carsByDate) {
        if (date >= p.startDate && date <= p.endDate) {
          cars.forEach(car => {
            periodCars.add(car.VIN);
          });
        }
      }

      for (const [date, vins] of defectsByDate) {
        if (date >= p.startDate && date <= p.endDate) {
          vins.forEach(vin => periodDefects.add(vin));
        }
      }

      const totalCars = periodCars.size;
      const defectVins = periodDefects.size;
      const drr = totalCars > 0 ? parseFloat(((1 - defectVins / totalCars) * 100).toFixed(2)) : 0;

      // Разбивка по моделям
      for (const [date, cars] of carsByDate) {
        if (date >= p.startDate && date <= p.endDate) {
          cars.forEach(car => {
            const model = car.MODEL;
            if (!models[model]) models[model] = { totalVins: 0, goodVins: 0 };
            models[model].totalVins += 1;
            if (!periodDefects.has(car.VIN)) {
              models[model].goodVins += 1;
            }
          });
        }
      }

      Object.keys(models).forEach(m => {
        const obj = models[m];
        obj.drr = obj.totalVins > 0 ? parseFloat(((obj.goodVins / obj.totalVins) * 100).toFixed(2)) : 0;
      });

      return { label: p.label, type: p.type, drr, totalVins: totalCars, goodVins: totalCars - defectVins, models };
    });

    // === СОХРАНЯЕМ В КЭШ ===
    setCache(drrLogisticsHistoryCache, cacheKey, results);

    res.json({ periods: results, fromCache: false });
  } catch (err) {
    console.error('Ошибка DRR Logistics History:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 2. ТОП ДЕФЕКТОВ ОТСУТСТВИЯ (Без герметика)
// ==========================================
app.get('/api/drr-logistics-top-absence', async (req, res) => {
  try {
    let { dateFrom, dateTo } = req.query;
    if (!dateFrom || !dateTo) {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = yesterday.toISOString().split('T')[0];
      dateFrom = yStr;
      dateTo = yStr;
    }

    // Кэш для топа
    const cacheKey = `top_absence=${dateFrom}_${dateTo}`;
    const cached = getCache(drrLogisticsHistoryCache, cacheKey);
    if (cached) {
      return res.json(cached);
    }

    const sql = `
      SELECT CONCAT(PART_NAME, ' - ', PROBLEM_TYPE) AS DEFECT, COUNT(DISTINCT VIN) AS CNT
      FROM (
        SELECT VIN, PART_NAME, PROBLEM_TYPE FROM at_biw_qm_defect_info WHERE DATE(CREATION_TIME) BETWEEN ? AND ?
        UNION ALL
        SELECT VIN, PART_NAME, PROBLEM_TYPE FROM at_paint_qm_defect_info WHERE DATE(CREATION_TIME) BETWEEN ? AND ?
        UNION ALL
        SELECT VIN, PART_NAME, PROBLEM_TYPE FROM at_qm_defect_info WHERE DATE(CREATION_TIME) BETWEEN ? AND ?
      ) d
      WHERE LOWER(TRIM(PROBLEM_TYPE)) LIKE '%отсутствие%'
        AND LOWER(TRIM(PROBLEM_TYPE)) NOT LIKE '%отсутствие герметика%'
      GROUP BY DEFECT
      ORDER BY CNT DESC
      LIMIT 10
    `;
    const [rows] = await pool.query(sql, [dateFrom, dateTo, dateFrom, dateTo, dateFrom, dateTo]);
    const result = rows.map(r => ({ defect: r.DEFECT, count: r.CNT }));

    setCache(drrLogisticsHistoryCache, cacheKey, result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
