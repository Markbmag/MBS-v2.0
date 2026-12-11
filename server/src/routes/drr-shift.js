// DRR по сменам: фото и метки (с очисткой).
// Фото хранятся в БД (колонка data LONGBLOB); старые записи без blob раздаются с диска.

const path = require('path');
const fs = require('fs');
const { SERVER_DIR } = require('../paths');
const { app } = require('../app');
const { notesPool } = require('../db');

/* ====================================================================== */
/* ============ DRR SHIFT — ФОТОГРАФИИ И МЕТКИ ========================== */
/* ====================================================================== */

const DRR_SHIFT_UPLOAD_DIR = path.join(SERVER_DIR, 'uploads', 'drr-shift');
if (!fs.existsSync(DRR_SHIFT_UPLOAD_DIR)) {
  fs.mkdirSync(DRR_SHIFT_UPLOAD_DIR, { recursive: true });
}

const DRR_SHIFT_PHOTO_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const DRR_SHIFT_MARK_TTL_MS  = 365 * 24 * 60 * 60 * 1000;

// Режим хранения файлов фото:
//   'db'    — новые фото пишутся ТОЛЬКО в БД (колонка data LONGBLOB), на диск не пишем;
//             старые записи без data раздаются с диска.
//   'both'  — (по умолчанию) новые фото пишутся и в БД, и на диск;
//             при отдаче приоритет диску, при отсутствии файла на диске — БД.
// Переключается переменной окружения DRR_PHOTOS_STORE=db|both
const DRR_PHOTOS_STORE = (process.env.DRR_PHOTOS_STORE || 'both').toLowerCase();

// Есть ли файл фото на локальном диске (в режиме 'db' файлов на диске нет)
function drrPhotoOnDisk(filename) {
  if (DRR_PHOTOS_STORE === 'db') return false;
  return fs.existsSync(path.join(DRR_SHIFT_UPLOAD_DIR, filename));
}

/* ---------- САМОПРОВЕРКА СХЕМЫ БД ---------- */
// Таблицы drr_shift_photos / drr_shift_marks должны существовать в БД notes
// (см. server/sql/drr-shift.sql). Если их нет — фото НЕ сохраняются:
// INSERT падает с ошибкой, а файл остаётся «сиротой» на диске.
// Создаём таблицы автоматически при старте сервера. Если таблицы уже есть,
// но созданы без нужных индексов — добавляем их (для очистки по TTL и LIKE-выборок).
async function ensureDrrShiftSchema() {
  try {
    await notesPool.query(`
      CREATE TABLE IF NOT EXISTS drr_shift_photos (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        photo_key VARCHAR(128) NOT NULL,
        filename VARCHAR(255) NOT NULL,
        data LONGBLOB NULL,
        mime VARCHAR(64) NOT NULL DEFAULT 'image/jpeg',
        uploaded_by VARCHAR(128) DEFAULT NULL,
        uploaded_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_dsp_photo_key (photo_key),
        KEY idx_dsp_uploaded_at (uploaded_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);
    await notesPool.query(`
      CREATE TABLE IF NOT EXISTS drr_shift_marks (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        mark_key VARCHAR(128) NOT NULL,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        UNIQUE KEY uniq_dsm_mark_key (mark_key),
        KEY idx_dsm_created_at (created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    // Индексы для существующих таблиц (CREATE TABLE IF NOT EXISTS их не трогает)
    const indexFixes = [
      ['drr_shift_photos', 'idx_dsp_uploaded_at', 'uploaded_at'],
      ['drr_shift_marks', 'idx_dsm_created_at', 'created_at'],
    ];
    for (const [table, indexName, column] of indexFixes) {
      try {
        const [rows] = await notesPool.query(
          `SELECT COUNT(*) AS c FROM information_schema.STATISTICS
           WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
          [table, indexName]
        );
        if (rows.length === 0 || Number(rows[0].c) === 0) {
          await notesPool.query(`ALTER TABLE ${table} ADD INDEX ${indexName} (${column})`);
          console.log(`[DRR SHIFT] Добавлен индекс ${indexName} к таблице ${table}`);
        }
      } catch {} // нет прав ALTER или таблица ещё не готова — не критично
    }

    // Колонка data LONGBLOB — хранение самих файлов фото в БД.
    // Если вы уже выполнили ALTER вручную — этот блок ничего не изменит.
    try {
      const [cols] = await notesPool.query(
        `SELECT COUNT(*) AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'drr_shift_photos' AND COLUMN_NAME = 'data'`,
      );
      if (Number(cols[0].c) === 0) {
        await notesPool.query(
          'ALTER TABLE drr_shift_photos ADD COLUMN data LONGBLOB NULL AFTER filename'
        );
        console.log('[DRR SHIFT] Добавлена колонка drr_shift_photos.data (LONGBLOB)');
      }
    } catch (err) {
      console.error('[DRR SHIFT] Не удалось добавить колонку data:', err.message);
    }

    console.log(`[DRR SHIFT] Схема БД проверена (drr_shift_photos, drr_shift_marks). Режим хранения фото: ${DRR_PHOTOS_STORE}`);
  } catch (err) {
    console.error('[DRR SHIFT] Не удалось проверить/создать таблицы:', err.message);
  }
}
ensureDrrShiftSchema();

/* ---------- ФОТО ---------- */

// Раздача файла по имени через API.
// Логика выбора источника (старые/новые фото):
//  - если файл есть на локальном диске — отдаём его (быстро, так работают старые записи);
//  - иначе ищем запись в БД по filename:
//      * если у записи есть data (LONGBLOB) — отдаём байты из БД (новые фото с любого инстанса);
//      * если data нет (старая запись, файл загружался другим инстансом) —
//        пробуем подтянуть файл с основного сервера (DRR_PHOTOS_ORIGIN), один раз кэшируем на диск.
app.get('/api/drr-shift-photos/file/:filename', async (req, res) => {
  try {
    const safeName = path.basename(req.params.filename);
    const filePath = path.join(DRR_SHIFT_UPLOAD_DIR, safeName);

    if (drrPhotoOnDisk(safeName)) return res.sendFile(filePath);

    const [rows] = await notesPool.query(
      'SELECT id, mime, data FROM drr_shift_photos WHERE filename = ?',
      [safeName]
    );
    if (rows.length === 0) return res.status(404).end();

    const row = rows[0];

    // Новый вариант: данные в БД
    if (row.data && row.data.length > 0) {
      const buf = Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
      res.setHeader('Content-Type', row.mime || 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=31536000');
      return res.end(buf);
    }

    // Старый вариант: файла нет здесь, данных в БД нет — пробуем скачать с основного сервера
    const origin = process.env.DRR_PHOTOS_ORIGIN; // напр. http://10.27.195.25:40000
    if (origin) {
      try {
        const remote = await fetchPhotosFromOrigin(origin, safeName);
        if (remote) {
          // Кэш на диск + заполнение data, чтобы больше не ходить на основной сервер
          try { fs.writeFileSync(filePath, remote); } catch {}
          try {
            await notesPool.query(
              'UPDATE drr_shift_photos SET data = ? WHERE id = ?',
              [remote, row.id]
            );
          } catch {}
          res.setHeader('Content-Type', row.mime || 'image/jpeg');
          res.setHeader('Cache-Control', 'public, max-age=31536000');
          return res.end(remote);
        }
      } catch {}
    }

    res.status(404).end();
  } catch (err) {
    res.status(500).end();
  }
});

// Простое скачивание файла с другого инстанса (без внешних зависимостей)
function fetchPhotosFromOrigin(originBase, filename) {
  return new Promise((resolve) => {
    try {
      const lib = originBase.startsWith('https:') ? require('https') : require('http');
      const url = new URL(`/api/drr-shift-photos/file/${encodeURIComponent(filename)}`, originBase);
      const req = lib.get(url, { timeout: 8000 }, (resp) => {
        if (resp.statusCode !== 200) { resp.resume(); return resolve(null); }
        const chunks = [];
        let size = 0;
        resp.on('data', c => { size += c.length; if (size <= 10 * 1024 * 1024) chunks.push(c); });
        resp.on('end', () => resolve(size <= 10 * 1024 * 1024 ? Buffer.concat(chunks) : null));
        resp.on('error', () => resolve(null));
      });
      req.on('timeout', () => { req.destroy(); resolve(null); });
      req.on('error', () => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

// Периодическая очистка старых фото
async function cleanupOldDrrShiftPhotos() {
  try {
    const cutoff = new Date(Date.now() - DRR_SHIFT_PHOTO_TTL_MS);
    const [old] = await notesPool.query(
      'SELECT id, filename FROM drr_shift_photos WHERE uploaded_at < ?',
      [cutoff]
    );
    for (const row of old) {
      const filePath = path.join(DRR_SHIFT_UPLOAD_DIR, row.filename);
      try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {}
    }
    if (old.length > 0) {
      await notesPool.query('DELETE FROM drr_shift_photos WHERE uploaded_at < ?', [cutoff]);
      console.log(`[DRR SHIFT PHOTOS] Очищено ${old.length} старых фото`);
    }
  } catch (err) {
    console.error('[DRR SHIFT PHOTOS] Ошибка очистки:', err.message);
  }
}
setInterval(cleanupOldDrrShiftPhotos, 24 * 60 * 60 * 1000);

/* Загрузка фото */
app.post('/api/drr-shift-photos/upload', async (req, res) => {
  try {
    const { photo_key, data, mime = 'image/jpeg', uploaded_by = null } = req.body;
    if (!photo_key || !data) {
      return res.status(400).json({ error: 'photo_key и data обязательны' });
    }

    let base64 = data;
    let detectedMime = mime;
    const m = data.match(/^data:(.+?);base64,(.*)$/);
    if (m) {
      detectedMime = m[1];
      base64 = m[2];
    }

    const buf = Buffer.from(base64, 'base64');
    if (buf.length > 5 * 1024 * 1024) {
      return res.status(413).json({ error: 'Файл больше 5 МБ' });
    }

    const ext = detectedMime.includes('png') ? 'png'
              : detectedMime.includes('webp') ? 'webp'
              : 'jpg';
    const filename = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const filePath = path.join(DRR_SHIFT_UPLOAD_DIR, filename);

    // Диск используем только в режиме 'both'. В режиме 'db' файл хранится только в БД.
    const writeToDisk = DRR_PHOTOS_STORE !== 'db';
    if (writeToDisk) {
      fs.writeFileSync(filePath, buf);
    }
    console.log(`[DRR SHIFT PHOTOS] Загрузка: ${filename} (${buf.length} байт, store=${DRR_PHOTOS_STORE})`);

    let result;
    try {
      [result] = await notesPool.query(
        'INSERT INTO drr_shift_photos (photo_key, filename, data, mime, uploaded_by) VALUES (?, ?, ?, ?, ?)',
        [photo_key, filename, buf, detectedMime, uploaded_by]
      );
    } catch (dbErr) {
      // Если запись в БД не удалась — удаляем файл, чтобы он не остался «сиротой»
      if (writeToDisk) { try { fs.unlinkSync(filePath); } catch {} }
      throw dbErr;
    }

    res.json({
      success: true,
      id: result.insertId,
      url: `/api/drr-shift-photos/file/${filename}`,
    });
  } catch (err) {
    console.error('Ошибка загрузки фото DRR SHIFT:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/* Все фото по префиксу ключа (одним запросом) */
app.get('/api/drr-shift-photos/all', async (req, res) => {
  try {
    const { prefix } = req.query;
    let sql = 'SELECT id, photo_key, filename, mime, uploaded_at, uploaded_by, (data IS NOT NULL) AS has_data FROM drr_shift_photos';
    const params = [];
    if (prefix) {
      sql += ' WHERE photo_key LIKE ?';
      params.push(`${prefix}%`);
    }
    sql += ' ORDER BY uploaded_at ASC';
    const [rows] = await notesPool.query(sql, params);

    const grouped = {};
    rows.forEach(r => {
      const url = `/api/drr-shift-photos/file/${r.filename}`;
      if (!grouped[r.photo_key]) grouped[r.photo_key] = [];
      grouped[r.photo_key].push({
        id: r.id,
        url,
        mime: r.mime,
        uploadedAt: r.uploaded_at,
        uploadedBy: r.uploaded_by,
        // true только для старых записей: нет blob в БД и нет файла на диске этого сервера
        missing: !Number(r.has_data) && !drrPhotoOnDisk(r.filename),
      });
    });

    res.json(grouped);
  } catch (err) {
    console.error('Ошибка получения всех фото DRR SHIFT:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/* Удаление фото */
app.delete('/api/drr-shift-photos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const [rows] = await notesPool.query('SELECT filename FROM drr_shift_photos WHERE id = ?', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Фото не найдено' });

    const filePath = path.join(DRR_SHIFT_UPLOAD_DIR, rows[0].filename);
    try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {}

    await notesPool.query('DELETE FROM drr_shift_photos WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (err) {
    console.error('Ошибка удаления фото DRR SHIFT:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/* ---------- МЕТКИ (жёлтые строки) ---------- */

// Очистка меток старше суток
async function cleanupOldDrrShiftMarks() {
  try {
    const cutoff = new Date(Date.now() - DRR_SHIFT_MARK_TTL_MS);
    const [result] = await notesPool.query(
      'DELETE FROM drr_shift_marks WHERE created_at < ?',
      [cutoff]
    );
    if (result.affectedRows > 0) {
      console.log(`[DRR SHIFT MARKS] Очищено ${result.affectedRows} старых меток`);
    }
  } catch (err) {
    console.error('[DRR SHIFT MARKS] Ошибка очистки:', err.message);
  }
}
cleanupOldDrrShiftMarks();
setInterval(cleanupOldDrrShiftMarks, 24 * 60 * 60 * 1000);

// Список меток по префиксу
app.get('/api/drr-shift-marks', async (req, res) => {
  try {
    const { prefix } = req.query;
    const cutoff = new Date(Date.now() - DRR_SHIFT_MARK_TTL_MS);
    let sql = 'SELECT mark_key FROM drr_shift_marks WHERE created_at >= ?';
    const params = [cutoff];
    if (prefix) {
      sql += ' AND mark_key LIKE ?';
      params.push(`${prefix}%`);
    }
    const [rows] = await notesPool.query(sql, params);
    res.json(rows.map(r => r.mark_key));
  } catch (err) {
    console.error('Ошибка получения меток DRR SHIFT:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Toggle метки (если есть — удалить, если нет — создать)
app.post('/api/drr-shift-marks/toggle', async (req, res) => {
  try {
    const { mark_key } = req.body;
    if (!mark_key) return res.status(400).json({ error: 'mark_key обязателен' });

    const [existing] = await notesPool.query(
      'SELECT id FROM drr_shift_marks WHERE mark_key = ?',
      [mark_key]
    );

    if (existing.length > 0) {
      await notesPool.query('DELETE FROM drr_shift_marks WHERE mark_key = ?', [mark_key]);
      return res.json({ success: true, marked: false });
    } else {
      await notesPool.query('INSERT IGNORE INTO drr_shift_marks (mark_key) VALUES (?)', [mark_key]);
      return res.json({ success: true, marked: true });
    }
  } catch (err) {
    console.error('Ошибка toggle метки DRR SHIFT:', err.message);
    res.status(500).json({ error: err.message });
  }
});