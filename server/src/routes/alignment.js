const { app } = require('../app');
const { hunterwaPool, mesPool, pool } = require('../db');

// ================== РАЗВАЛ-СХОЖДЕНИЕ (HUNTER WA) ==================
// ================== ВСПОМОГАТЕЛЬНЫЕ ФУНКЦИИ ==================

// 1. Поиск полного VIN по короткому (единая функция)
async function getFullVin(shortVin) {
  if (!shortVin) return '';
  try {
    const [mesVins] = await mesPool.query(
      `SELECT DISTINCT vin FROM ti_mes_movement WHERE vin LIKE CONCAT('%', ?, '%') LIMIT 1`,
      [shortVin]
    );
    if (mesVins.length > 0) return mesVins[0].vin;

    const [iotVins] = await pool.query(
      `SELECT DISTINCT vin FROM work_order WHERE vin LIKE CONCAT('%', ?, '%') LIMIT 1`,
      [shortVin]
    );
    if (iotVins.length > 0) return iotVins[0].vin;

    const [ncaVins] = await pool.query(
      `SELECT DISTINCT vin FROM higoplat_lingxi.at_im_execute_result WHERE vin LIKE CONCAT('%', ?, '%') LIMIT 1`,
      [shortVin]
    );
    if (ncaVins.length > 0) return ncaVins[0].vin;
  } catch (e) {
    console.error('[getFullVin] Ошибка:', e.message);
  }
  return shortVin;
}

// 1b. Батч-поиск полных VIN по списку коротких (для графиков по моделям)
//     Делает 2 запроса вместо 3×N.
async function getFullVinsBatch(shortVins) {
  const result = new Map();
  if (!shortVins || shortVins.length === 0) return result;
  const uniq = [...new Set(shortVins.filter(Boolean))];

  // MES
  try {
    const clauses = uniq.map(() => `vin LIKE CONCAT('%', ?)`).join(' OR ');
    const [rows] = await mesPool.query(
      `SELECT DISTINCT vin FROM ti_mes_movement WHERE ${clauses}`,
      uniq
    );
    for (const r of rows) {
      const v = r.vin;
      const sv = uniq.find(s => v && v.endsWith(s));
      if (sv && !result.has(sv)) result.set(sv, v);
    }
  } catch (e) {
    console.error('[getFullVinsBatch MES]', e.message);
  }

  // work_order (IoT)
  const rem1 = uniq.filter(sv => !result.has(sv));
  if (rem1.length > 0) {
    try {
      const clauses = rem1.map(() => `vin LIKE CONCAT('%', ?)`).join(' OR ');
      const [rows] = await pool.query(
        `SELECT DISTINCT vin FROM work_order WHERE ${clauses}`,
        rem1
      );
      for (const r of rows) {
        const v = r.vin;
        const sv = rem1.find(s => v && v.endsWith(s));
        if (sv && !result.has(sv)) result.set(sv, v);
      }
    } catch (e) {
      console.error('[getFullVinsBatch work_order]', e.message);
    }
  }

  // at_im_execute_result (IoT)
  const rem2 = uniq.filter(sv => !result.has(sv));
  if (rem2.length > 0) {
    try {
      const clauses = rem2.map(() => `vin LIKE CONCAT('%', ?)`).join(' OR ');
      const [rows] = await pool.query(
        `SELECT DISTINCT vin FROM higoplat_lingxi.at_im_execute_result WHERE ${clauses}`,
        rem2
      );
      for (const r of rows) {
        const v = r.vin;
        const sv = rem2.find(s => v && v.endsWith(s));
        if (sv && !result.has(sv)) result.set(sv, v);
      }
    } catch (e) {
      console.error('[getFullVinsBatch at_im_execute_result]', e.message);
    }
  }

  // Fallback — короткий VIN сам по себе
  for (const sv of uniq) {
    if (!result.has(sv)) result.set(sv, sv);
  }

  return result;
}

// 2. Все AGM-замеры по VIN (массив), с опциональным фильтром по датам.
//    Возвращает [{ measurement_id, creation_time, date, time, values }]
async function fetchAgmMeasurements(fullVin, hunterVin, dateFrom = null, dateTo = null) {
  const exactVin = (fullVin || hunterVin || '').trim();
  const sourceVin = (hunterVin || fullVin || '').trim();
  const suffix = sourceVin.length > 8 ? sourceVin.slice(-8) : sourceVin;

  if (!exactVin && !suffix) return [];

  try {
    const params = [exactVin, suffix];
    let dateFilter = '';
    if (dateFrom && dateTo) {
      dateFilter = 'AND er.creation_time >= ? AND er.creation_time <= ?';
      params.push(dateFrom, dateTo);
    }

    const [measurements] = await pool.execute(
      `SELECT
         er.id AS measurement_id,
         DATE_FORMAT(er.creation_time, '%Y-%m-%d %H:%i:%s') AS creation_time,
         DATE_FORMAT(er.creation_time, '%Y-%m-%d') AS date,
         DATE_FORMAT(er.creation_time, '%H:%i') AS time
       FROM higoplat_lingxi.at_im_execute_result er
       WHERE (TRIM(er.vin) = TRIM(?) OR TRIM(er.vin) LIKE CONCAT('%', ?))
         AND EXISTS (
           SELECT 1 FROM higoplat_lingxi.at_im_execute_result_info i2
           WHERE i2.ier_id = er.id AND i2.item_name LIKE 'NCATable%'
         )
         ${dateFilter}
       ORDER BY er.creation_time DESC`,
      params
    );

    if (measurements.length === 0) return [];

    const ids = measurements.map(m => m.measurement_id);
    const placeholders = ids.map(() => '?').join(',');
    const [items] = await pool.execute(
      `SELECT ier_id, item_name, item_value
       FROM higoplat_lingxi.at_im_execute_result_info
       WHERE ier_id IN (${placeholders}) AND item_name LIKE 'NCATable%'`,
      ids
    );

    const byId = new Map();
    for (const it of items) {
      if (!byId.has(it.ier_id)) byId.set(it.ier_id, []);
      byId.get(it.ier_id).push(it);
    }

    return measurements.map(m => ({
      measurement_id: m.measurement_id,
      creation_time: m.creation_time,
      date: m.date,
      time: m.time,
      values: mapAgmValues(byId.get(m.measurement_id) || [])
    }));
  } catch (e) {
    console.error('[IoT AGM measurements] ОШИБКА SQL:', e.message);
    return [];
  }
}

// 3. Маппинг полей (без изменений)
function mapAgmValues(items) {
  const map = {};
  for (const it of items) {
    if (!it.item_name) continue;
    map[it.item_name] = it.item_value;
  }

  return {
    f_camber_l: map['NCATable_NCA_Camber_LF'],
    f_camber_l_result: map['NCATable_NCA_Camber_LF_Result'],
    f_camber_r: map['NCATable_NCA_Camber_RF'],
    f_camber_r_result: map['NCATable_NCA_Camber_RF_Result'],
    f_camber_diff: map['NCATable_NCA_Camber_FCross'] || map['NCATable_NCA_Camber_Fcross'],
    f_camber_diff_result: map['NCATable_NCA_Camber_FCross_Result'] || map['NCATable_NCA_Camber_Fcross_Result'],

    f_toe_l: map['NCATable_NCA_Toe_LF'],
    f_toe_l_result: map['NCATable_NCA_Toe_LF_Result'],
    f_toe_r: map['NCATable_NCA_Toe_RF'],
    f_toe_r_result: map['NCATable_NCA_Toe_RF_Result'],
    f_toe_total: map['NCATable_NCA_Toe_FTotal'] || map['NCATable_NCA_Toe_FCross'],
    f_toe_total_result: map['NCATable_NCA_Toe_FTotal_Result'] || map['NCATable_NCA_Toe_FCross_Result'],

    f_caster_l: map['NCATable_NCA_Caster_LF'],
    f_caster_l_result: map['NCATable_NCA_Caster_LF_Result'],
    f_caster_r: map['NCATable_NCA_Caster_RF'],
    f_caster_r_result: map['NCATable_NCA_Caster_RF_Result'],
    f_caster_diff: map['NCATable_NCA_Caster_FCross'] || map['NCATable_NCA_Caster_Fcross'],
    f_caster_diff_result: map['NCATable_NCA_Caster_FCross_Result'] || map['NCATable_NCA_Caster_Fcross_Result'],

    f_kpi_l: map['NCATable_NCA_SAI_LF'],
    f_kpi_l_result: map['NCATable_NCA_SAI_LF_Result'],
    f_kpi_r: map['NCATable_NCA_SAI_RF'],
    f_kpi_r_result: map['NCATable_NCA_SAI_RF_Result'],
    f_kpi_diff: map['NCATable_NCA_SAI_FCross'] || map['NCATable_NCA_SAI_Fcross'],
    f_kpi_diff_result: map['NCATable_NCA_SAI_FCross_Result'] || map['NCATable_NCA_SAI_Fcross_Result'],

    r_camber_l: map['NCATable_NCA_Camber_LR'],
    r_camber_l_result: map['NCATable_NCA_Camber_LR_Result'],
    r_camber_r: map['NCATable_NCA_Camber_RR'],
    r_camber_r_result: map['NCATable_NCA_Camber_RR_Result'],
    r_camber_diff: map['NCATable_NCA_Camber_RCross'] || map['NCATable_NCA_Camber_Rcross'],
    r_camber_diff_result: map['NCATable_NCA_Camber_RCross_Result'] || map['NCATable_NCA_Camber_Rcross_Result'],

    r_toe_l: map['NCATable_NCA_Toe_LR'],
    r_toe_l_result: map['NCATable_NCA_Toe_LR_Result'],
    r_toe_r: map['NCATable_NCA_Toe_RR'],
    r_toe_r_result: map['NCATable_NCA_Toe_RR_Result'],
    r_toe_total: map['NCATable_NCA_Toe_RTotal'] || map['NCATable_NCA_Toe_RCross'],
    r_toe_total_result: map['NCATable_NCA_Toe_RTotal_Result'] || map['NCATable_NCA_Toe_RCross_Result'],

    r_thrust: map['NCATable_NCA_SWA'],
    r_thrust_result: map['NCATable_NCA_SWA_Result']
  };
}


// ================== ЭНДПОИНТЫ ==================

// 1. Список моделей (без изменений)
app.get('/api/alignment-models', async (req, res) => {
  try {
    const [rows] = await hunterwaPool.execute(`
      SELECT DISTINCT full_model_name
      FROM reports
      WHERE full_model_name LIKE 'AGM>%'
      ORDER BY full_model_name
    `);
    const models = rows.map(r => r.full_model_name.replace('AGM>', '').trim());
    res.json(models);
  } catch (error) {
    console.error('[ALIGNMENT MODELS]', error);
    res.status(500).json({ error: 'Ошибка получения моделей' });
  }
});

// 2. Данные для графиков — Hunter + IoT агрегируются по дням раздельно
//    ±90° — сенсорное «нет данных»: в avg не участвует, считается отдельно.
app.get('/api/alignment-charts', async (req, res) => {
  const { model, startDate, endDate } = req.query;

  if (!startDate || !endDate) {
    return res.status(400).json({ error: 'Необходимы параметры: startDate, endDate' });
  }

  try {
    const startDateTime = `${startDate} 00:00:00`;
    const endDateTime = `${endDate} 23:59:59`;

    const queryParams = [startDateTime, endDateTime];
    let whereModel = '';
    if (model && model !== 'ALL') {
      whereModel = 'AND r.full_model_name = ?';
      queryParams.push(`AGM>${model}`);
    }

    // --- Hunter: один ряд на отчёт (с short_vin) ---
    const [rows] = await hunterwaPool.execute(`
      SELECT
        r.id AS report_id,
        r.vin AS short_vin,
        DATE_FORMAT(r.begin_date, '%Y-%m-%d') as date,
        DATE_FORMAT(r.begin_date, '%H:%i') as time,

        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: левый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_camber_l,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: правый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_camber_r,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: левое' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_toe_l,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: правое' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_toe_r,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: суммарное' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_toe_total,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: левый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_caster_l,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: правый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_caster_r,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: левый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_kpi_l,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: правый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_f_kpi_r,

        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: левый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_r_camber_l,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: правый' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_r_camber_r,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: левое' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_r_toe_l,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: правое' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_r_toe_r,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: суммарное' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_r_toe_total,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Угол движения' THEN COALESCE(v.after_value, v.before_value) END) AS hunter_r_thrust

      FROM reports r
      JOIN report_axles ax ON ax.report_id = r.id
      JOIN report_axle_values v ON v.axle_id = ax.id
      WHERE r.begin_date >= ?
        AND r.begin_date <= ?
        ${whereModel}
      GROUP BY r.id
      ORDER BY r.begin_date ASC
    `, queryParams);

    if (rows.length === 0) return res.json([]);

    // Уникальные короткие VIN
    const uniqueShortVins = [...new Set(
      rows.map(r => r.short_vin ? r.short_vin.trim() : '').filter(Boolean)
    )];

    // Батч-поиск полных VIN + все AGM-замеры (в диапазоне дат)
    const fullVinMap = await getFullVinsBatch(uniqueShortVins);
    const agmByVin = new Map();
    await Promise.all(uniqueShortVins.map(async (sv) => {
      const fv = fullVinMap.get(sv) || sv;
      const ms = await fetchAgmMeasurements(fv, sv, startDateTime, endDateTime);
      agmByVin.set(sv, ms);
    }));

    // ---- Hunter rows (с vin для модалки) ----
    const hunterRows = rows.map(r => {
      const f_camber_diff = (r.hunter_f_camber_l != null && r.hunter_f_camber_r != null)
        ? r.hunter_f_camber_l - r.hunter_f_camber_r : null;
      const f_caster_diff = (r.hunter_f_caster_l != null && r.hunter_f_caster_r != null)
        ? r.hunter_f_caster_l - r.hunter_f_caster_r : null;
      const f_kpi_diff = (r.hunter_f_kpi_l != null && r.hunter_f_kpi_r != null)
        ? r.hunter_f_kpi_l - r.hunter_f_kpi_r : null;
      const r_camber_diff = (r.hunter_r_camber_l != null && r.hunter_r_camber_r != null)
        ? r.hunter_r_camber_l - r.hunter_r_camber_r : null;

      return {
        source: 'hunter',
        vin: r.short_vin ? r.short_vin.trim() : '',
        date: r.date,
        time: r.time,
        hunter_f_camber_l: r.hunter_f_camber_l,
        hunter_f_camber_r: r.hunter_f_camber_r,
        hunter_f_camber_diff: f_camber_diff,
        hunter_f_toe_l: r.hunter_f_toe_l,
        hunter_f_toe_r: r.hunter_f_toe_r,
        hunter_f_toe_total: r.hunter_f_toe_total,
        hunter_f_caster_l: r.hunter_f_caster_l,
        hunter_f_caster_r: r.hunter_f_caster_r,
        hunter_f_caster_diff: f_caster_diff,
        hunter_f_kpi_l: r.hunter_f_kpi_l,
        hunter_f_kpi_r: r.hunter_f_kpi_r,
        hunter_f_kpi_diff: f_kpi_diff,
        hunter_r_camber_l: r.hunter_r_camber_l,
        hunter_r_camber_r: r.hunter_r_camber_r,
        hunter_r_camber_diff: r_camber_diff,
        hunter_r_toe_l: r.hunter_r_toe_l,
        hunter_r_toe_r: r.hunter_r_toe_r,
        hunter_r_toe_total: r.hunter_r_toe_total,
        hunter_r_thrust: r.hunter_r_thrust
      };
    });

    // ---- AGM rows (с vin из ключа мапы) ----
    const agmRows = [];
    for (const [sv, measurements] of agmByVin.entries()) {
      for (const m of measurements) {
        const v = m.values || {};
        const num = (x) => (x != null && x !== '' && !isNaN(Number(x))) ? Number(x) : null;
        const fl = num(v.f_camber_l);
        const fr = num(v.f_camber_r);
        const cl = num(v.f_caster_l);
        const cr = num(v.f_caster_r);
        const kl = num(v.f_kpi_l);
        const kr = num(v.f_kpi_r);
        const rl = num(v.r_camber_l);
        const rr = num(v.r_camber_r);

        agmRows.push({
          source: 'agm',
          vin: sv,
          date: m.date,
          time: m.time,
          measurement_id: m.measurement_id,
          agm_f_camber_l: fl,
          agm_f_camber_r: fr,
          agm_f_camber_diff: (fl != null && fr != null) ? fl - fr : null,
          agm_f_toe_l: num(v.f_toe_l),
          agm_f_toe_r: num(v.f_toe_r),
          agm_f_toe_total: num(v.f_toe_total),
          agm_f_caster_l: cl,
          agm_f_caster_r: cr,
          agm_f_caster_diff: (cl != null && cr != null) ? cl - cr : null,
          agm_f_kpi_l: kl,
          agm_f_kpi_r: kr,
          agm_f_kpi_diff: (kl != null && kr != null) ? kl - kr : null,
          agm_r_camber_l: rl,
          agm_r_camber_r: rr,
          agm_r_camber_diff: (rl != null && rr != null) ? rl - rr : null,
          agm_r_toe_l: num(v.r_toe_l),
          agm_r_toe_r: num(v.r_toe_r),
          agm_r_toe_total: num(v.r_toe_total),
          agm_r_thrust: num(v.r_thrust)
        });
      }
    }

    // Группировка по дате
    const byDate = new Map();
    for (const h of hunterRows) {
      if (!byDate.has(h.date)) byDate.set(h.date, { hunter: [], agm: [] });
      byDate.get(h.date).hunter.push(h);
    }
    for (const a of agmRows) {
      if (!byDate.has(a.date)) byDate.set(a.date, { hunter: [], agm: [] });
      byDate.get(a.date).agm.push(a);
    }

    // --- Сенсорное значение: ровно ±90 — «нет данных», в расчёт не берём ---
    const SENTINEL = 90;

    const avgOf = (arr, key) => {
      const vals = [];
      for (const x of arr) {
        const v = x[key];
        if (v === null || v === undefined || v === '') continue;
        const n = typeof v === 'string' ? parseFloat(v) : v;
        if (isNaN(n)) continue;
        if (Math.abs(n) === SENTINEL) continue; // 90 — не учитываем
        vals.push(n);
      }
      return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
    };

    const countSentinel = (arr, key) => {
      let n = 0;
      for (const x of arr) {
        const v = x[key];
        if (v === null || v === undefined || v === '') continue;
        const num = typeof v === 'string' ? parseFloat(v) : v;
        if (!isNaN(num) && Math.abs(num) === SENTINEL) n++;
      }
      return n;
    };

    const hunterFields = [
      'hunter_f_camber_l','hunter_f_camber_r','hunter_f_camber_diff',
      'hunter_f_toe_l','hunter_f_toe_r','hunter_f_toe_total',
      'hunter_f_caster_l','hunter_f_caster_r','hunter_f_caster_diff',
      'hunter_f_kpi_l','hunter_f_kpi_r','hunter_f_kpi_diff',
      'hunter_r_camber_l','hunter_r_camber_r','hunter_r_camber_diff',
      'hunter_r_toe_l','hunter_r_toe_r','hunter_r_toe_total','hunter_r_thrust'
    ];
    const agmFields = [
      'agm_f_camber_l','agm_f_camber_r','agm_f_camber_diff',
      'agm_f_toe_l','agm_f_toe_r','agm_f_toe_total',
      'agm_f_caster_l','agm_f_caster_r','agm_f_caster_diff',
      'agm_f_kpi_l','agm_f_kpi_r','agm_f_kpi_diff',
      'agm_r_camber_l','agm_r_camber_r','agm_r_camber_diff',
      'agm_r_toe_l','agm_r_toe_r','agm_r_toe_total','agm_r_thrust'
    ];

    const merged = [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, { hunter, agm }]) => {
        const row = {
          date: `${date.substring(8, 10)}.${date.substring(5, 7)}`,
          fullDate: `${date.substring(8, 10)}.${date.substring(5, 7)}.${date.substring(0, 4)}`,
          hunter_cars: hunter.length,
          agm_cars: agm.length,
          cars: hunter.length,
          hunter_vins: [...new Set(hunter.map(h => h.vin).filter(Boolean))],
          agm_vins: [...new Set(agm.map(a => a.vin).filter(Boolean))],
          hunter_sentinel_count: 0,
          agm_sentinel_count: 0
        };
        for (const f of hunterFields) {
          row[f] = avgOf(hunter, f);
          row.hunter_sentinel_count += countSentinel(hunter, f);
        }
        for (const f of agmFields) {
          row[f] = avgOf(agm, f);
          row.agm_sentinel_count += countSentinel(agm, f);
        }
        return row;
      });

    res.json(merged);
  } catch (error) {
    console.error('[ALIGNMENT CHARTS API] Ошибка:', error);
    res.status(500).json({ error: 'Ошибка при получении данных для графиков' });
  }
});

// 3. Табличный отчёт по VIN — с историей замеров IoT
app.get('/api/alignment-report', async (req, res) => {
  let { vin } = req.query;
  if (!vin) return res.status(400).json({ error: 'VIN parameter is required' });
  vin = vin.trim();

  try {
    const hunterQueryVin = vin.length > 10 ? vin.slice(-8) : vin;

    // 1. Полный VIN + все AGM-замеры
    const fullVin = await getFullVin(hunterQueryVin);
    const agmMeasurements = await fetchAgmMeasurements(fullVin, hunterQueryVin);
    const iotFound = agmMeasurements.length > 0;

    // 2. Hunter
    const [rows] = await hunterwaPool.execute(`
      SELECT
        r.id AS report_id, r.vin, r.begin_date, r.full_model_name,

        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: левый' THEN v.before_value END) AS f_camber_l_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: левый' THEN v.after_value END) AS f_camber_l_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: левый' THEN v.spec_min END) AS f_camber_l_min,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: левый' THEN v.spec_max END) AS f_camber_l_max,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: правый' THEN v.before_value END) AS f_camber_r_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Развал: правый' THEN v.after_value END) AS f_camber_r_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: левое' THEN v.before_value END) AS f_toe_l_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: левое' THEN v.after_value END) AS f_toe_l_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: левое' THEN v.spec_min END) AS f_toe_l_min,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: левое' THEN v.spec_max END) AS f_toe_l_max,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: правое' THEN v.before_value END) AS f_toe_r_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: правое' THEN v.after_value END) AS f_toe_r_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: суммарное' THEN v.before_value END) AS f_toe_total_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: суммарное' THEN v.after_value END) AS f_toe_total_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: суммарное' THEN v.spec_min END) AS f_toe_total_min,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Схождение: суммарное' THEN v.spec_max END) AS f_toe_total_max,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: левый' THEN v.before_value END) AS f_caster_l_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: левый' THEN v.after_value END) AS f_caster_l_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: левый' THEN v.spec_min END) AS f_caster_l_min,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: левый' THEN v.spec_max END) AS f_caster_l_max,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: правый' THEN v.before_value END) AS f_caster_r_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Продольный наклон шкворня: правый' THEN v.after_value END) AS f_caster_r_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: левый' THEN v.before_value END) AS f_kpi_l_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: левый' THEN v.after_value END) AS f_kpi_l_after,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: левый' THEN v.spec_min END) AS f_kpi_l_min,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: левый' THEN v.spec_max END) AS f_kpi_l_max,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: правый' THEN v.before_value END) AS f_kpi_r_before,
        MAX(CASE WHEN ax.axle_index = 0 AND v.name = 'Поперечный наклон шкворня: правый' THEN v.after_value END) AS f_kpi_r_after,

        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: левый' THEN v.before_value END) AS r_camber_l_before,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: левый' THEN v.after_value END) AS r_camber_l_after,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: левый' THEN v.spec_min END) AS r_camber_l_min,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: левый' THEN v.spec_max END) AS r_camber_l_max,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: правый' THEN v.before_value END) AS r_camber_r_before,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Развал: правый' THEN v.after_value END) AS r_camber_r_after,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: левое' THEN v.before_value END) AS r_toe_l_before,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: левое' THEN v.after_value END) AS r_toe_l_after,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: левое' THEN v.spec_min END) AS r_toe_l_min,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: левое' THEN v.spec_max END) AS r_toe_l_max,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: правое' THEN v.before_value END) AS r_toe_r_before,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: правое' THEN v.after_value END) AS r_toe_r_after,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: суммарное' THEN v.before_value END) AS r_toe_total_before,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: суммарное' THEN v.after_value END) AS r_toe_total_after,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: суммарное' THEN v.spec_min END) AS r_toe_total_min,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Схождение: суммарное' THEN v.spec_max END) AS r_toe_total_max,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Угол движения' THEN v.before_value END) AS r_thrust_before,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Угол движения' THEN v.after_value END) AS r_thrust_after,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Угол движения' THEN v.spec_min END) AS r_thrust_min,
        MAX(CASE WHEN ax.axle_index = 1 AND v.name = 'Угол движения' THEN v.spec_max END) AS r_thrust_max

      FROM reports r
      JOIN report_axles ax ON ax.report_id = r.id
      JOIN report_axle_values v ON v.axle_id = ax.id
      WHERE r.vin LIKE CONCAT('%', ?)
      GROUP BY r.id
      ORDER BY r.begin_date DESC
    `, [hunterQueryVin]);

    // 3. Оба источника пусты
    if (rows.length === 0 && !iotFound) {
      return res.json({
        hunterFound: false,
        iotFound: false,
        message: 'Нет данных в IoT и Hunter',
        reports: [],
        agmMeasurements: []
      });
    }

    // 4. Только IoT (Hunter пуст)
    if (rows.length === 0 && iotFound) {
      return res.json({
        hunterFound: false,
        iotFound: true,
        message: 'Нет данных в Hunter. Показаны только данные IoT.',
        reports: [{
          report_id: null,
          vin: fullVin,
          shortVin: hunterQueryVin,
          begin_date: null,
          full_model_name: null,
          requestedVin: fullVin,
          hunterAvailable: false,
          iotAvailable: true
        }],
        agmMeasurements
      });
    }

    // 5. Hunter есть
    const prepared = rows.map((r) => ({
      ...r,
      requestedVin: fullVin,
      shortVin: r.vin ? r.vin.trim() : '',
      hunterAvailable: true,
      iotAvailable: iotFound
    }));

    return res.json({
      hunterFound: true,
      iotFound,
      message: iotFound ? null : 'Нет данных в IoT. Показаны только данные Hunter.',
      reports: prepared,
      agmMeasurements
    });

  } catch (error) {
    console.error('[ALIGNMENT REPORT API] Ошибка:', error);
    res.status(500).json({ error: 'Ошибка при получении отчёта' });
  }
});
