import path = require('node:path');
import fs = require('node:fs/promises');
import { randomUUID } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import type { Request } from 'express';
import type { PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import type { ImportOptions } from './workspace-ingest.cts';
import { collections, breadcrumbs } from './workspace-catalog.cts';
import { pool, RequestError } from './workspace-search.cts';

const directory = path.resolve(__dirname, '../../data/workspaces/datasets');
const files = new Map<string, ImportOptions['format']>([
  ['.csv', 'csv'],
  ['.tsv', 'csv'],
  ['.txt', 'csv'],
  ['.xlsx', 'xlsx'],
  ['.xlsm', 'xlsx'],
  ['.parquet', 'parquet'],
] as const);
const filePattern = /^ds_[0-9a-f]{32}\.parquet$/;
const db = () => pool('NOTES');
type Access = Awaited<ReturnType<typeof collections>>;
function validateName(s: unknown) {
  if (typeof s !== 'string' || !s.trim() || s.trim().length > 200)
    throw new RequestError(422, 'Enter a name of up to 200 characters');
  return s.trim();
}
function text(s: unknown) {
  if (s != null && (typeof s !== 'string' || s.length > 5000))
    throw new RequestError(422, 'Invalid description');
  return typeof s === 'string' ? s.trim() || null : null;
}
export async function personalId() {
  await db().execute(
    'INSERT INTO mbs_collections(name,owner_id,personal_owner_id,archived,created_at,updated_at) VALUES (?,1,1,0,?,?) ON DUPLICATE KEY UPDATE id=id',
    ["MBS's collection", Date.now() / 1000, Date.now() / 1000],
  );
  return Number(
    (await db().execute<RowDataPacket[]>('SELECT id FROM mbs_collections WHERE personal_owner_id=1'))[0][0]
      .id,
  );
}
export async function collectionList() {
  const personal_id = await personalId(),
    visible = await collections();
  return {
    personal_id,
    collections: [...visible.values()]
      .map(({ row, access, shared, manage, ancestors }) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        parent_id: ancestors.slice(1).find((id) => visible.has(id)) ?? null,
        personal: row.personal_owner_id != null,
        mine: row.id === personal_id,
        archived: !!row.archived,
        access,
        can_manage: manage,
        shared,
        updated_at: row.updated_at,
      }))
      .sort(
        (a, b) =>
          Number(b.mine) - Number(a.mine) ||
          Number(a.personal) - Number(b.personal) ||
          a.name.localeCompare(b.name),
      ),
  };
}
function need(ac: Access, id: number, edit = false) {
  const c = ac.get(id);
  if (!c) throw new RequestError(404, 'Collection not found');
  if (edit && c.access !== 'edit') throw new RequestError(403, 'Editing this collection is not allowed');
  return c;
}
const selection =
  'SELECT d.*,u.username AS owner FROM mbs_datasets d LEFT JOIN mbs_users u ON u.id=d.owner_id';
function summary(r: RowDataPacket, ac: Access) {
  const c = need(ac, r.collection_id);
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    collection_id: r.collection_id,
    collection: { id: c.row.id, name: c.row.name },
    owner: r.owner,
    archived: !!r.archived,
    columns: JSON.parse(r.columns),
    row_count: r.row_count,
    size_bytes: r.size_bytes,
    source_name: r.source_name,
    source_format: r.source_format,
    access: c.access,
    created_at: r.created_at,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
  };
}
export async function datasets(q: Request['query']) {
  const archived = q.archived === 'true',
    ac = await collections(archived || q.collection != null);
  const limit = Number(q.limit ?? 200);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new RequestError(422, 'Invalid limit');
  let ids = [...ac.keys()].filter((id) => !archived || ac.get(id)?.access === 'edit');
  if (q.collection != null) {
    const id = Number(q.collection);
    need(ac, id);
    ids = ids.filter((k) => k === id);
  }
  if (!ids.length) return [];
  const [rows] = await db().query<RowDataPacket[]>(
    selection +
      ' WHERE d.collection_id IN (?) AND d.archived=?' +
      (q.q ? ' AND (d.name LIKE ? OR d.description LIKE ? OR d.source_name LIKE ?)' : '') +
      ' ORDER BY d.updated_at DESC LIMIT ?',
    [ids, archived, ...(q.q ? Array(3).fill('%' + String(q.q) + '%') : []), limit],
  );
  return rows.map((r) => summary(r, ac));
}
export async function dataset(id: number) {
  const ac = await collections(true),
    [rows] = await db().execute<RowDataPacket[]>(selection + ' WHERE d.id=?', [id]);
  if (!rows[0] || !ac.has(rows[0].collection_id)) throw new RequestError(404, 'Dataset not found');
  return { ...summary(rows[0], ac), path: breadcrumbs(ac, rows[0].collection_id) };
}
type IngestResult = Awaited<ReturnType<typeof import('./workspace-ingest.cts').ingest>>;
let jobs = 0;
function convert(options: ImportOptions): Promise<IngestResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(require.resolve('./workspace-ingest.cts'), {
      execArgv: ['--require', require.resolve('tsx/cjs')],
      workerData: { job: 'dataset', options },
      resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new RequestError(503, 'The file conversion took too long'));
    }, 180000);
    worker.once('message', (m) => {
      clearTimeout(timer);
      if (m.error) reject(new RequestError(400, m.error));
      else resolve(m.result);
    });
    worker.once('error', () => {
      clearTimeout(timer);
      reject(new RequestError(503, 'Could not start the dataset reader'));
    });
    worker.once('exit', () => {
      clearTimeout(timer);
      reject(new RequestError(503, 'Dataset reader stopped'));
    });
  });
}
const audit = (conn: PoolConnection, action: string, phrase: string) =>
  conn.execute("INSERT INTO mbs_audit_log(ts,username,action,phrase,status) VALUES (?,'MBS',?,?,'ok')", [
    Date.now() / 1000,
    action,
    phrase.slice(0, 200),
  ]);
export async function upload(req: Request) {
  const q = req.query,
    full = String(q.filename ?? ''),
    filename = path.win32.basename(full),
    ext = path.extname(filename).toLowerCase();
  const format = files.get(ext);
  if (!filename || full.length > 255 || !format)
    throw new RequestError(400, 'Upload a CSV, TSV, Excel or Parquet file');
  const label = validateName(String(q.name ?? '').trim() || path.parse(filename).name || 'Uploaded file'),
    description = text(q.description);
  const delimiter = String(q.delimiter ?? 'auto'),
    encoding = String(q.encoding ?? 'auto'),
    number_format = String(q.number_format ?? 'auto');
  if (
    !['auto', 'comma', 'semicolon', 'tab', 'pipe'].includes(delimiter) ||
    !['auto', 'utf-8', 'windows-1251', 'windows-1252', 'latin-1', 'utf-16'].includes(encoding) ||
    !['auto', 'comma', 'point'].includes(number_format) ||
    (delimiter === 'comma' && number_format === 'comma')
  )
    throw new RequestError(422, 'Invalid CSV options');
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw new RequestError(400, 'Empty upload');
  if (jobs >= 2) throw new RequestError(429, 'Two dataset imports are already running');
  const collectionId = q.collection_id != null ? Number(q.collection_id) : await personalId();
  need(await collections(), collectionId, true);
  if (jobs >= 2) throw new RequestError(429, 'Two dataset imports are already running');
  jobs++;
  const uid = randomUUID().replaceAll('-', ''),
    file = 'ds_' + uid + '.parquet',
    src = path.join(directory, 'upload_' + uid + ext),
    target = path.join(directory, file);
  let removeUnregisteredFile = true;
  try {
    await fs.mkdir(directory, { recursive: true });
    await fs.writeFile(src, req.body, { flag: 'wx' });
    const result = await convert({
      src,
      target,
      format,
      delimiter,
      encoding,
      header: q.header !== 'false',
      number_format,
      sheet: typeof q.sheet === 'string' ? q.sheet : undefined,
    });
    const conn = await db().getConnection();
    let id: number;
    try {
      await conn.beginTransaction();
      need(await collections(false, conn), collectionId, true);
      const now = Date.now() / 1000;
      const [r] = await conn.execute<ResultSetHeader>(
        "INSERT INTO mbs_datasets(name,description,collection_id,owner_id,archived,file,`columns`,row_count,size_bytes,source_name,source_format,created_at,updated_at,updated_by) VALUES (?,?,?,1,0,?,?,?,?,?,?,?,?,'MBS')",
        [
          label,
          description,
          collectionId,
          file,
          JSON.stringify(result.columns),
          result.row_count,
          result.size_bytes,
          filename,
          format,
          now,
          now,
        ],
      );
      id = r.insertId;
      await audit(
        conn,
        'dataset_upload',
        filename + ' -> dataset ' + id + ' (' + result.row_count + ' rows)',
      );
      // A lost connection can hide a successful COMMIT. Preserve its Parquet file.
      removeUnregisteredFile = false;
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    return { ...(await dataset(id)), read_as: result.read_as };
  } finally {
    jobs--;
    await fs.rm(src, { force: true });
    await fs.rm(src + '.utf8.csv', { force: true });
    if (removeUnregisteredFile) await fs.rm(target, { force: true });
  }
}
export async function changeDataset(id: number, changes: Record<string, unknown> | null) {
  const conn = await db().getConnection();
  let removed: string | null = null;
  try {
    await conn.beginTransaction();
    const [rows] = await conn.execute<RowDataPacket[]>('SELECT * FROM mbs_datasets WHERE id=? FOR UPDATE', [
      id,
    ]);
    const r = rows[0],
      ac = await collections(true, conn);
    if (!r || !ac.has(r.collection_id)) throw new RequestError(404, 'Dataset not found');
    need(ac, r.collection_id, true);
    if (changes === null) {
      if (!r.archived) throw new RequestError(409, 'Archive the dataset first');
      await conn.execute('DELETE FROM mbs_datasets WHERE id=?', [id]);
      removed = r.file;
      await audit(conn, 'dataset_delete', 'dataset ' + id);
    } else {
      const data: Record<string, string | number | null> = {};
      if (changes.name != null) data.name = validateName(changes.name);
      if ('description' in changes) data.description = text(changes.description);
      if (changes.collection_id != null) {
        const cid = Number(changes.collection_id);
        need(ac, cid, true);
        data.collection_id = cid;
      }
      if (changes.archived != null) {
        if (typeof changes.archived !== 'boolean') throw new RequestError(422, 'Invalid archive state');
        data.archived = Number(changes.archived);
      }
      if (Object.keys(data).length)
        await conn.execute(
          'UPDATE mbs_datasets SET ' +
            Object.keys(data)
              .map((k) => k + '=?')
              .join(',') +
            ",updated_at=?,updated_by='MBS' WHERE id=?",
          [...Object.values(data), Date.now() / 1000, id],
        );
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  if (changes !== null) return dataset(id);
  if (removed && filePattern.test(removed))
    await fs
      .rm(path.join(directory, removed), { force: true, maxRetries: 4, retryDelay: 120 })
      .catch(() => console.warn('[MBS] Archived dataset file awaiting cleanup'));
  return { deleted: id };
}
