const { app } = require('../app');
const { notesPool, pool } = require('../db');

const ExcelJS = require('exceljs');
const AdmZip = require('adm-zip');

const WS_MAX_ZIP_BYTES = 200 * 1024 * 1024;

const wsChunk = (arr, size) => {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
};

const wsCellValue = (cell) => {
  if (!cell) return '';
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map(r => r.text).join('');
    if (typeof v.text === 'string') return v.text;
    if (v.result !== undefined && v.result !== null) return String(v.result);
    return '';
  }
  return String(v);
};

// ======================================================================
// 1. Данные
// ======================================================================
app.get('/api/workshop/data', async (req, res) => {
  try {
    const [parts] = await notesPool.query('SELECT * FROM ws_parts');
    const [incidents] = await notesPool.query('SELECT * FROM ws_incidents');
    const [positions] = await notesPool.query('SELECT * FROM ws_positions');
    const [partIncidents] = await notesPool.query('SELECT * FROM ws_part_incidents');
    const [partPositions] = await notesPool.query('SELECT * FROM ws_part_positions');

    res.json({
      parts,
      incidents,
      positions,
      links: { partIncidents, partPositions },
    });
  } catch (err) {
    console.error('Ошибка /api/workshop/data:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ======================================================================
// 2. Синхронизация из IOT
// ======================================================================
app.post('/api/workshop/sync-iot', async (req, res) => {
  let conn;
  try {
    conn = await notesPool.getConnection();
    await conn.beginTransaction();

    // --- 2.1 Синхронизация справочника позиций из car_position ---
    const [carPositions] = await pool.query('SELECT position_code, position_desc FROM car_position');
    const posValues = [];
    const knownPositionDescs = new Set();
    const descToCode = new Map();

    carPositions.forEach(p => {
      if (p.position_code && p.position_desc) {
        const code = String(p.position_code).trim();
        const desc = String(p.position_desc).trim();
        posValues.push([code, desc]);
        knownPositionDescs.add(desc);
        if (!descToCode.has(desc)) descToCode.set(desc, code);
      }
    });

    for (const batch of wsChunk(posValues, 500)) {
      await conn.query('INSERT IGNORE INTO ws_positions (code, desc_text) VALUES ?', [batch]);
    }

    // --- 2.2 Синхронизация связей из car_part_position ---
    const [carPartPositions] = await pool.query('SELECT part_code, position_code FROM car_part_position');
    const cppLinks = [];
    const partsFromCpp = new Map();

    carPartPositions.forEach(p => {
      if (p.part_code && p.position_code) {
        const partCode = String(p.part_code).trim();
        const posCode = String(p.position_code).trim();
        cppLinks.push([partCode, posCode]);
        partsFromCpp.set(partCode, [partCode, partCode]); // desc временно = код, перезапишется из дефектов
      }
    });

    // --- 2.3 Синхронизация дефектов, деталей и топ-инцидентов ---
    const [defects] = await pool.query(`
      SELECT DISTINCT
        part_code              AS partCode,
        PART_NAME              AS partDesc,
        PROBLEM_CLASSIFICATION AS incidentCode,
        PROBLEM_TYPE           AS incidentDesc,
        position               AS positionDesc
      FROM at_qm_defect_info
      WHERE part_code IS NOT NULL AND part_code != ''
        AND PART_NAME IS NOT NULL AND PART_NAME != ''
        AND PROBLEM_TYPE IS NOT NULL AND PROBLEM_TYPE != ''
        AND CREATION_TIME >= DATE_SUB(NOW(), INTERVAL 90 DAY)
    `);

    const partsMap = new Map(partsFromCpp);
    const incidentsMap = new Map();
    const textPositionsMap = new Map();
    const partIncidentLinksSet = new Set();
    const partPositionLinksSet = new Set();

    // Заполняем связки из car_part_position
    cppLinks.forEach(([pc, pos]) => partPositionLinksSet.add(`${pc}|${pos}`));

    defects.forEach(row => {
      const partCode = String(row.partCode).trim();
      const partDesc = String(row.partDesc || '').trim();
      const incCode = row.incidentCode ? String(row.incidentCode).trim() : '';
      const incDesc = row.incidentDesc ? String(row.incidentDesc).trim() : '';
      const posDesc = row.positionDesc ? String(row.positionDesc).trim() : '';

      if (partCode && partDesc) partsMap.set(partCode, [partCode, partDesc]);

      if (incCode && incDesc) {
        incidentsMap.set(incCode, [incCode, incDesc]);
        if (partCode) partIncidentLinksSet.add(`${partCode}|${incCode}`);
      }

      if (posDesc && partCode) {
        let posCode = descToCode.get(posDesc);
        if (!posCode) {
          // Текстовая позиция, которой нет в справочнике car_position
          posCode = posDesc;
          textPositionsMap.set(posDesc, [posDesc, posDesc]);
        }
        partPositionLinksSet.add(`${partCode}|${posCode}`);
      }
    });

    const partIncidentLinks = [...partIncidentLinksSet].map(s => s.split('|'));
    const partPositionLinks = [...partPositionLinksSet].map(s => s.split('|'));

    // Вставляем всё батчами
    for (const batch of wsChunk([...partsMap.values()], 500)) {
      await conn.query('INSERT IGNORE INTO ws_parts (code, desc_text) VALUES ?', [batch]);
    }
    for (const batch of wsChunk([...incidentsMap.values()], 500)) {
      await conn.query('INSERT IGNORE INTO ws_incidents (code, desc_text) VALUES ?', [batch]);
    }
    for (const batch of wsChunk([...textPositionsMap.values()], 500)) {
      await conn.query('INSERT IGNORE INTO ws_positions (code, desc_text) VALUES ?', [batch]);
    }
    for (const batch of wsChunk(partIncidentLinks, 500)) {
      await conn.query('INSERT IGNORE INTO ws_part_incidents (part_code, problem_code) VALUES ?', [batch]);
    }
    for (const batch of wsChunk(partPositionLinks, 500)) {
      await conn.query('INSERT IGNORE INTO ws_part_positions (part_code, position_code) VALUES ?', [batch]);
    }

    await conn.commit();
    res.json({ success: true, synced: defects.length });
  } catch (err) {
    if (conn) { try { await conn.rollback(); } catch {} }
    console.error('Ошибка синхронизации Workshop:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// ======================================================================
// 3. Сохранение изменений
// ======================================================================
app.post('/api/workshop/save', async (req, res) => {
  let conn;
  try {
    const { parts, incidents, positions, links } = req.body || {};

    conn = await notesPool.getConnection();
    await conn.beginTransaction();

    if (Array.isArray(parts) && parts.length > 0) {
      const values = parts.filter(p => p && p.code).map(p => [
        String(p.code).trim(), String(p.desc_text || '').trim(), p.have_child ? 1 : 0, p.is_deleted ? 1 : 0,
      ]);
      for (const batch of wsChunk(values, 500)) {
        await conn.query(`INSERT INTO ws_parts (code, desc_text, have_child, is_deleted) VALUES ? ON DUPLICATE KEY UPDATE desc_text = VALUES(desc_text), have_child = VALUES(have_child), is_deleted = VALUES(is_deleted)`, [batch]);
      }
    }

    if (Array.isArray(incidents) && incidents.length > 0) {
      const values = incidents.filter(i => i && i.code).map(i => [
        String(i.code).trim(), String(i.desc_text || '').trim(), i.is_deleted ? 1 : 0,
      ]);
      for (const batch of wsChunk(values, 500)) {
        await conn.query(`INSERT INTO ws_incidents (code, desc_text, is_deleted) VALUES ? ON DUPLICATE KEY UPDATE desc_text = VALUES(desc_text), is_deleted = VALUES(is_deleted)`, [batch]);
      }
    }

    if (Array.isArray(positions) && positions.length > 0) {
      const values = positions.filter(p => p && p.code).map(p => [
        String(p.code).trim(),
        p.desc_text ? String(p.desc_text).trim() : null,
        p.export_code ? String(p.export_code).trim() : null, // Для "хвостов" (Верх, Лев)
        p.is_deleted ? 1 : 0,
      ]);
      for (const batch of wsChunk(values, 500)) {
        await conn.query(`INSERT INTO ws_positions (code, desc_text, export_code, is_deleted) VALUES ? ON DUPLICATE KEY UPDATE desc_text = VALUES(desc_text), export_code = VALUES(export_code), is_deleted = VALUES(is_deleted)`, [batch]);
      }
    }

    if (links && Array.isArray(links.partIncidents)) {
      await conn.query('DELETE FROM ws_part_incidents');
      const values = links.partIncidents.filter(li => li && li.part_code && li.problem_code).map(li => [String(li.part_code).trim(), String(li.problem_code).trim()]);
      for (const batch of wsChunk(values, 500)) {
        await conn.query('INSERT IGNORE INTO ws_part_incidents (part_code, problem_code) VALUES ?', [batch]);
      }
    }

    if (links && Array.isArray(links.partPositions)) {
      await conn.query('DELETE FROM ws_part_positions');
      const values = links.partPositions.filter(lp => lp && lp.part_code && lp.position_code).map(lp => [String(lp.part_code).trim(), String(lp.position_code).trim()]);
      for (const batch of wsChunk(values, 500)) {
        await conn.query('INSERT IGNORE INTO ws_part_positions (part_code, position_code) VALUES ?', [batch]);
      }
    }

    await conn.commit();
    res.json({ success: true });
  } catch (err) {
    if (conn) { try { await conn.rollback(); } catch {} }
    console.error('Ошибка сохранения Workshop:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});

// ======================================================================
// 4. Проверка перед экспортом
// ======================================================================
app.get('/api/workshop/export-check', async (req, res) => {
  try {
    const [positions] = await notesPool.query('SELECT * FROM ws_positions WHERE is_deleted = 0');
    const [partPositions] = await notesPool.query('SELECT * FROM ws_part_positions');

    // Позиции без кода: текстовые (Верх, Лев), у которых export_code пуст
    const unmapped = positions.filter(p => {
      const isNumeric = /^\d+$/.test(p.code); // 115 - число
      const hasExportCode = p.export_code && p.export_code.trim();
      return !isNumeric && !hasExportCode;
    });

    const unmappedSet = new Set(unmapped.map(p => p.code));
    const lostLinks = partPositions.filter(pp => unmappedSet.has(pp.position_code)).length;

    res.json({
      totalPositions: positions.length,
      mappedPositions: positions.length - unmapped.length,
      unmappedPositions: unmapped.map(p => ({ code: p.code, desc_text: p.desc_text })),
      lostLinks,
      readyToExport: unmapped.length === 0,
    });
  } catch (err) {
    console.error('Ошибка /api/workshop/export-check:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ======================================================================
// 5. Экспорт ZIP
// ======================================================================
app.get('/api/workshop/export', async (req, res) => {
  try {
    const [parts] = await notesPool.query('SELECT * FROM ws_parts');
    const [incidents] = await notesPool.query('SELECT * FROM ws_incidents');
    const [positions] = await notesPool.query('SELECT * FROM ws_positions');
    const [partIncidents] = await notesPool.query('SELECT * FROM ws_part_incidents');
    const [partPositions] = await notesPool.query('SELECT * FROM ws_part_positions');

    const activeParts = parts.filter(p => !p.is_deleted);
    const activeIncidents = incidents.filter(i => !i.is_deleted);
    const activePositions = positions.filter(p => !p.is_deleted);

    const activePartCodes = new Set(activeParts.map(p => p.code));
    const activeIncidentCodes = new Set(activeIncidents.map(i => i.code));

    // Карта: code → export_code (для текстовых) или сам code (для числовых)
    const positionCodeMap = new Map();
    activePositions.forEach(p => {
      const isNumeric = /^\d+$/.test(p.code);
      const ec = (p.export_code || '').trim();
      if (isNumeric) {
        positionCodeMap.set(p.code, p.code);
      } else if (ec) {
        positionCodeMap.set(p.code, ec);
      }
    });

    const activePartIncidents = partIncidents.filter(pi =>
      activePartCodes.has(pi.part_code) && activeIncidentCodes.has(pi.problem_code)
    );
    // Оставляем только те связи, для которых есть маппинг позиции
    const activePartPositions = partPositions.filter(pp =>
      activePartCodes.has(pp.part_code) && positionCodeMap.has(pp.position_code)
    );

    // 1. Генерируем все Excel-файлы в память
    const wbParts = new ExcelJS.Workbook();
    const wsParts = wbParts.addWorksheet('Sheet1');
    wsParts.addRow(['code', 'desc', 'haveChild']);
    activeParts.forEach(p => wsParts.addRow([p.code, String(p.desc_text || ''), p.have_child ? 'true' : 'false']));
    const bufParts = await wbParts.xlsx.writeBuffer();

    const wbInc = new ExcelJS.Workbook();
    const wsInc = wbInc.addWorksheet('Sheet1');
    wsInc.addRow(['code', 'desc']);
    activeIncidents.forEach(i => wsInc.addRow([i.code, String(i.desc_text || '')]));
    const bufInc = await wbInc.xlsx.writeBuffer();

    const wbPI = new ExcelJS.Workbook();
    const wsPI = wbPI.addWorksheet('Sheet1');
    wsPI.addRow(['partCode', 'problemCode']);
    activePartIncidents.forEach(pi => wsPI.addRow([pi.part_code, pi.problem_code]));
    const bufPI = await wbPI.xlsx.writeBuffer();

    const wbPos = new ExcelJS.Workbook();
    const wsPos = wbPos.addWorksheet('Sheet1');
    wsPos.addRow(['partCode', 'positionCode']);
    activePartPositions.forEach(pp => {
      wsPos.addRow([pp.part_code, positionCodeMap.get(pp.position_code)]);
    });
    const bufPos = await wbPos.xlsx.writeBuffer();

    const wbGrp = new ExcelJS.Workbook();
    const wsGrp = wbGrp.addWorksheet('Sheet1');
    wsGrp.addRow(['code', 'desc']);
    activeIncidents.forEach(i => wsGrp.addRow([i.code, String(i.desc_text || '')]));
    const bufGrp = await wbGrp.xlsx.writeBuffer();

    // 2. Собираем ZIP-архив с помощью AdmZip (вместо archiver)
    const zip = new AdmZip();

    zip.addFile('Детали Part.xlsx', Buffer.from(bufParts));
    zip.addFile('Ошибки Incident.xlsx', Buffer.from(bufInc));
    zip.addFile('Деталь дефект Part Incidents (1).xlsx', Buffer.from(bufPI));
    zip.addFile('Локации Part Position.xlsx', Buffer.from(bufPos));
    zip.addFile('Ошибки и их группы Incident Group.xlsx', Buffer.from(bufGrp));

    const zipBuffer = zip.toBuffer();

    // 3. Отправляем готовый ZIP
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Workshop_Dictionaries.zip"');
    res.send(zipBuffer);

  } catch (err) {
    console.error('Ошибка экспорта Workshop:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    }
  }
});

// ======================================================================
// 6. Импорт ZIP
// ======================================================================
app.post('/api/workshop/import', async (req, res) => {
  let conn;
  try {
    const { data: base64Data } = req.body || {};
    if (!base64Data) return res.status(400).json({ error: 'Нет данных для импорта' });

    const zipBuffer = Buffer.from(base64Data, 'base64');
    if (zipBuffer.length > WS_MAX_ZIP_BYTES) {
      return res.status(413).json({ error: `ZIP больше ${WS_MAX_ZIP_BYTES / 1024 / 1024} МБ` });
    }

    let zip;
    try { zip = new AdmZip(zipBuffer); } catch (e) { return res.status(400).json({ error: 'Неверный формат ZIP' }); }

    const zipEntries = zip.getEntries();
    const hasPartsFile = zipEntries.some(e => e.entryName.includes('Детали Part'));
    const hasIncidentsFile = zipEntries.some(e => e.entryName.includes('Ошибки Incident'));
    const hasPartIncidentsFile = zipEntries.some(e => e.entryName.includes('Деталь дефект Part Incidents'));
    const hasPartPositionsFile = zipEntries.some(e => e.entryName.includes('Локации Part Position'));

    if (!hasPartsFile && !hasIncidentsFile && !hasPartIncidentsFile && !hasPartPositionsFile) {
      return res.status(400).json({ error: 'В ZIP нет ожидаемых файлов' });
    }

    conn = await notesPool.getConnection();
    await conn.beginTransaction();

    // Строим reverse-map: export_code (число) → code (число или текст)
    const [existingPositions] = await conn.query('SELECT code, export_code FROM ws_positions WHERE is_deleted = 0');
    const reverseMap = new Map();
    existingPositions.forEach(p => {
      const isNumeric = /^\d+$/.test(p.code);
      if (isNumeric) reverseMap.set(p.code, p.code);
      else if (p.export_code) reverseMap.set(p.export_code.trim(), p.code);
    });

    const skippedPositionCodes = new Set();

    if (hasPartIncidentsFile) await conn.query('DELETE FROM ws_part_incidents');
    if (hasPartPositionsFile) await conn.query('DELETE FROM ws_part_positions');

    for (const entry of zipEntries) {
      const fileName = entry.entryName;
      if (!fileName.endsWith('.xlsx')) continue;

      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(entry.getData());
      const ws = wb.getWorksheet(1);
      if (!ws) continue;

      if (fileName.includes('Детали Part.xlsx')) {
        const rows = [];
        ws.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const code = wsCellValue(row.getCell(1)).trim();
          const desc = wsCellValue(row.getCell(2)).trim();
          const hcRaw = wsCellValue(row.getCell(3)).trim().toLowerCase();
          const hc = (hcRaw === 'true' || hcRaw === '1') ? 1 : 0;
          if (code) rows.push([code, desc, hc, 0]);
        });
        for (const batch of wsChunk(rows, 500)) {
          await conn.query(`INSERT INTO ws_parts (code, desc_text, have_child, is_deleted) VALUES ? ON DUPLICATE KEY UPDATE desc_text = VALUES(desc_text), have_child = VALUES(have_child), is_deleted = 0`, [batch]);
        }
      }
      else if (fileName.includes('Ошибки Incident.xlsx')) {
        const rows = [];
        ws.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const code = wsCellValue(row.getCell(1)).trim();
          const desc = wsCellValue(row.getCell(2)).trim();
          if (code) rows.push([code, desc, 0]);
        });
        for (const batch of wsChunk(rows, 500)) {
          await conn.query(`INSERT INTO ws_incidents (code, desc_text, is_deleted) VALUES ? ON DUPLICATE KEY UPDATE desc_text = VALUES(desc_text), is_deleted = 0`, [batch]);
        }
      }
      else if (fileName.includes('Деталь дефект Part Incidents')) {
        const rows = [];
        ws.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const pc = wsCellValue(row.getCell(1)).trim();
          const prc = wsCellValue(row.getCell(2)).trim();
          if (pc && prc) rows.push([pc, prc]);
        });
        for (const batch of wsChunk(rows, 500)) {
          await conn.query('INSERT IGNORE INTO ws_part_incidents (part_code, problem_code) VALUES ?', [batch]);
        }
      }
      else if (fileName.includes('Локации Part Position')) {
        const rows = [];
        ws.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const pc = wsCellValue(row.getCell(1)).trim();
          const posCodeInFile = wsCellValue(row.getCell(2)).trim();
          if (!pc || !posCodeInFile) return;

          const internalCode = reverseMap.get(posCodeInFile);
          if (internalCode) rows.push([pc, internalCode]);
          else skippedPositionCodes.add(posCodeInFile);
        });
        for (const batch of wsChunk(rows, 500)) {
          await conn.query('INSERT IGNORE INTO ws_part_positions (part_code, position_code) VALUES ?', [batch]);
        }
      }
    }

    await conn.commit();
    res.json({ success: true, skippedPositionCodes: [...skippedPositionCodes] });
  } catch (err) {
    if (conn) { try { await conn.rollback(); } catch {} }
    console.error('Ошибка импорта Workshop:', err);
    res.status(500).json({ error: err.message });
  } finally {
    if (conn) conn.release();
  }
});
