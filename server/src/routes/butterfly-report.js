const { app } = require('../app');
const { pool, notesPool } = require('../db');
const { IMPORT_PASSWORD } = require('../config/passwords');

const MODEL = 'JELAND J6';

const SUPPORTED_MODELS = [
    'JELAND J6',
    'ESTEO MX',
    'TENET A8',
    'JELAND J7',
    'JELAND J8'
];

const parts = new Map(Object.entries({
    'front-bumper': 'Бампер передний',
    'side-left': 'Боковина L',
    'side-right': 'Боковина R',
    'front-fender-left': 'Крыло переднее L',
    'front-fender-right': 'Крыло переднее R',
    'front-door-left': 'Дверь FL',
    'front-door-right': 'Дверь FR',
    'rear-door-left': 'Дверь RL',
    'rear-door-right': 'Дверь RR',
    hood: 'Капот',
    roof: 'Крыша',
    'trunk-lid': 'Крышка багажника',
    'rear-hatch': 'Дверь багажника',
}));

function normalizeButterflyModel(value) {
    const model = String(value ?? '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, ' ');

    const aliases = {
        'J6': 'JELAND J6',
        'JELAND J6': 'JELAND J6',
        'MX': 'ESTEO MX',
        'ESTEO MX': 'ESTEO MX',
        'A8': 'TENET A8',
        'TENET A8': 'TENET A8',
        'J7': 'JELAND J7',
        'JELAND J7': 'JELAND J7',
        'J8': 'JELAND J8',
        'JELAND J8': 'JELAND J8',
    };

    return aliases[model] || null;
}

const normalizedWorkOrderModel = `
    CASE UPPER(TRIM(wo.MODEL))
        WHEN 'J6' THEN 'JELAND J6'
        WHEN 'JELAND J6' THEN 'JELAND J6'
        WHEN 'MX' THEN 'ESTEO MX'
        WHEN 'ESTEO MX' THEN 'ESTEO MX'
        WHEN 'A8' THEN 'TENET A8'
        WHEN 'TENET A8' THEN 'TENET A8'
        WHEN 'J7' THEN 'JELAND J7'
        WHEN 'JELAND J7' THEN 'JELAND J7'
        WHEN 'J8' THEN 'JELAND J8'
        WHEN 'JELAND J8' THEN 'JELAND J8'
        ELSE UPPER(TRIM(wo.MODEL))
    END
`;

const normalizedTrackingModel = `
    CASE UPPER(TRIM(MODEL))
        WHEN 'J6' THEN 'JELAND J6'
        WHEN 'JELAND J6' THEN 'JELAND J6'
        WHEN 'MX' THEN 'ESTEO MX'
        WHEN 'ESTEO MX' THEN 'ESTEO MX'
        WHEN 'A8' THEN 'TENET A8'
        WHEN 'TENET A8' THEN 'TENET A8'
        WHEN 'J7' THEN 'JELAND J7'
        WHEN 'JELAND J7' THEN 'JELAND J7'
        WHEN 'J8' THEN 'JELAND J8'
        WHEN 'JELAND J8' THEN 'JELAND J8'
        ELSE UPPER(TRIM(MODEL))
    END
`;

const minutes = '(HOUR(d.CREATION_TIME) * 60 + MINUTE(d.CREATION_TIME))';

const shiftDay = `
    IF(
        ${minutes} <= 90,
        DATE_SUB(d.CREATION_TIME, INTERVAL 1 DAY),
        d.CREATION_TIME
    )
`;

const shift = `
    CASE
        WHEN ${minutes} BETWEEN 91 AND 469 THEN 'C'
        WHEN (
            MOD(WEEKOFYEAR(${shiftDay}), 2) = 1
        ) = (
            ${minutes} BETWEEN 470 AND 1000
        ) THEN 'A'
        ELSE 'B'
    END
`;

let sourceFields;

async function getSourceFields() {
    if (sourceFields) return sourceFields;

    const [columns] = await pool.query(
        'SHOW COLUMNS FROM at_qm_defect_info'
    );

    const names = new Set(
        columns.map(c => c.Field.toUpperCase())
    );

    const coord = [
        'PROBLEM_COORDINATE',
        'PROBLEM COORDINATE'
    ].find(name => names.has(name));

    if (!coord) {
        throw new Error('Missing defect coordinate column');
    }

    sourceFields = {
        coord,
        category: names.has('CLASS')
    };

    return sourceFields;
}

function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }

    const day = new Date(value + 'T00:00:00Z');

    return Number.isFinite(day.valueOf())
        && day.toISOString().startsWith(value);
}

function validGrid(rows, columns) {
    return Number.isInteger(rows)
        && rows >= 1
        && rows <= 40
        && Number.isInteger(columns)
        && columns >= 1
        && columns <= 26;
}

app.get('/api/butterfly-report/data', async (req, res) => {
    const q = req.query;

    if (
        Object.values(q).some(v => typeof v !== 'string' || v.length > 250) ||
        [q.dateFrom, q.dateTo].some(v => v && !validDate(v)) ||
        (q.dateFrom && q.dateTo && q.dateFrom > q.dateTo) ||
        (q.shift && !['A', 'B', 'C'].includes(q.shift))
    ) {
        return res.status(400).json({ message: 'Проверьте значения фильтров и границы периода.' });
    }

    let selectedModel = null;
    if (q.model) {
        selectedModel = normalizeButterflyModel(q.model);
        if (!selectedModel) {
            return res.status(400).json({ message: 'Неизвестная модель.' });
        }
    }

    try {
        const { coord } = await getSourceFields();

        const where = ['d.PART_NAME IS NOT NULL', "TRIM(d.PART_NAME) <> ''"];
        const params = [];

        const addFilter = (sql, val) => {
            if (val) { where.push(sql); params.push(val); }
        };

        addFilter('LOCATE(?, d.VIN) > 0', q.vin);
        addFilter('d.POST_NAME = ?', q.post);
        addFilter('d.PART_NAME = ?', q.part);
        addFilter('d.PROBLEM_TYPE = ?', q.defect);
        addFilter('d.CHECK_POINT = ?', q.checkpoint);
        addFilter('d.CREATION_TIME >= ?', q.dateFrom && q.dateFrom + ' 01:31:00');
        addFilter('d.CREATION_TIME < DATE_ADD(?, INTERVAL 1 DAY)', q.dateTo && q.dateTo + ' 01:31:00');
        addFilter(`(${shift}) = ?`, q.shift);

        const modelSql = `(SELECT IF(MIN(${normalizedWorkOrderModel})=MAX(${normalizedWorkOrderModel}),MAX(${normalizedWorkOrderModel}),NULL) FROM work_order wo WHERE wo.VIN=d.VIN)`;

        if (selectedModel) {
            where.push(`${modelSql} = ?`);
            params.push(selectedModel);
        }

        const sql = `
            SELECT d.VIN, d.PART_NAME, d.PROBLEM_TYPE, d.PROBLEM_DESCRIPTION,
            d.\`${coord}\` AS PROBLEM_COORDINATE, d.POST_NAME, d.CHECK_POINT, d.CREATION_TIME,
            ${modelSql} AS MODEL, ${shift} AS SHIFT, DATE(${shiftDay}) AS SHIFT_DATE
            FROM at_qm_defect_info d
            WHERE ${where.join(' AND ')}
            ORDER BY d.CREATION_TIME DESC
        `.replace(/\s+/g, ' ');

        const [rows] = await pool.query(sql, params);

        let carsCount = 0;
        if (q.dateFrom && q.dateTo) {
            const cp72Where = [
                "WC_NAME IN ('CP72')",
                "CREATION_TIME >= ?",
                "CREATION_TIME < DATE_ADD(?, INTERVAL 1 DAY)"
            ];
            const cp72Params = [q.dateFrom + ' 01:31:00', q.dateTo + ' 01:31:00'];

            if (selectedModel) {
                cp72Where.push(`(${normalizedTrackingModel}) = ?`);
                cp72Params.push(selectedModel);
            }

            const cp72Sql = `SELECT COUNT(DISTINCT VIN) AS CARS_COUNT FROM at_om_wiptrackinghistory WHERE ${cp72Where.join(' AND ')}`.replace(/\s+/g, ' ');
            const [countRows] = await pool.query(cp72Sql, cp72Params);
            carsCount = countRows[0]?.CARS_COUNT || 0;
        }

        return res.json({
            rows,
            carsCount,
            categoryAvailable: false
        });

    } catch (err) {
        console.error('[Butterfly] defect query:', err.code || err.message);
        return res.status(503).json({
            message: 'Не удалось прочитать данные из IoT. Проверьте подключение и структуру источника.'
        });
    }
});

app.get('/api/butterfly-report/config', async (req, res) => {
    const model = req.query.model
        ? normalizeButterflyModel(req.query.model)
        : MODEL;

    if (!model || !SUPPORTED_MODELS.includes(model)) {
        return res.status(400).json({ message: 'Неизвестная модель.' });
    }

    try {
        const [rows] = await notesPool.query(
            `SELECT PART_ID, GRID_ROWS, GRID_COLUMNS
             FROM butterfly_grid_config
             WHERE MODEL = ?`,
            [model]
        );

        const configs = {};
        for (const { PART_ID, GRID_ROWS, GRID_COLUMNS } of rows) {
            if (parts.has(PART_ID) && validGrid(GRID_ROWS, GRID_COLUMNS)) {
                configs[PART_ID] = {
                    rows: GRID_ROWS,
                    columns: GRID_COLUMNS
                };
            }
        }

        return res.json(configs);
    } catch (err) {
        console.error('[Butterfly] grid read:', err.code || err.message);
        return res.status(503).json({
            message: `Общие настройки сеток модели ${model} недоступны.`
        });
    }
});

app.put('/api/butterfly-report/config', async (req, res) => {
    const { password, partId, rows, columns } = req.body || {};
    const model = normalizeButterflyModel(req.body?.model || MODEL);

    if (!IMPORT_PASSWORD || password !== IMPORT_PASSWORD) {
        return res.status(403).json({ message: 'Неверный пароль.' });
    }

    if (
        !model
        || !SUPPORTED_MODELS.includes(model)
        || !parts.has(partId)
        || !validGrid(rows, columns)
        || (partId === 'rear-hatch' && model !== 'JELAND J8')
        || (partId === 'trunk-lid' && model === 'JELAND J8')
    ) {
        return res.status(400).json({
            message: 'Допустимы 1–26 столбцов и 1–40 строк.'
        });
    }

    try {
        await notesPool.query(
            `INSERT INTO butterfly_grid_config
                (MODEL, PART_ID, PART_NAME, GRID_COLUMNS, GRID_ROWS)
             VALUES (?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                GRID_COLUMNS = ?,
                GRID_ROWS = ?`,
            [
                model,
                partId,
                parts.get(partId),
                columns,
                rows,
                columns,
                rows
            ]
        );

        return res.json({ model, rows, columns });
    } catch (err) {
        console.error('[Butterfly] grid save:', err.code || err.message);
        return res.status(503).json({
            message: 'Не удалось сохранить сетку в локальной базе MBS.'
        });
    }
});
