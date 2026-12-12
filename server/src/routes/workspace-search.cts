import { collectionList, datasets, dataset, upload, changeDataset } from '../services/search/workspace-datasets.cts';
import { glossary, metrics } from '../services/search/workspace-glossary.cts';
import { columnValues, describe, tableNames as names } from '../services/search/workspace-schema.cts';
import {
  home,
  prefs,
  updatePrefs,
  listItems,
  openItem,
  favorite,
  itemHistory,
  createDashboard,
} from '../services/search/workspace-catalog.cts';
import express = require('express');
import type { Request, Response } from 'express';
import type { WebSocket } from 'ws';
import {
  RequestError,
  source,
  sources,
  pool,
  schema,
  textColumn,
  options,
  mode,
  createTask,
  getTask,
  selectRows,
} from '../services/search/workspace-search.cts';
import type { Key } from '../services/search/workspace-search.cts';

export const router = express.Router();
type Handler = (req: Request, res: Response) => Promise<unknown>;
const route =
  (handler: Handler): express.RequestHandler =>
  (req, res, next) => {
    handler(req, res).catch((error) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof RequestError) res.status(error.status).json({ detail: error.message });
      else {
        console.warn('[MBS Search]', error.code ?? error.name);
        res
          .status(503)
          .json({ detail: 'Could not read the database. Check the connection and permissions.' });
      }
    });
  };
router.get(
  '/api/glossary',
  route(async (req, res) =>
    res.json({ terms: await glossary(String(req.query.q ?? ''), req.query.archived === 'true') }),
  ),
);
router.get(
  '/api/metrics',
  route(async (req, res) =>
    res.json({
      metrics: req.query.archived === 'true' ? [] : await metrics(req.query.connection as string | undefined),
    }),
  ),
);
router.get(
  '/api/home',
  route(async (_req, res) => res.json(await home())),
);
router.get(
  '/api/account/prefs',
  route(async (_req, res) => res.json(await prefs())),
);
router.put(
  '/api/account/prefs',
  route(async (req, res) => {
    let changes;
    try {
      changes = JSON.parse(req.body.toString());
    } catch {
      throw new RequestError(400, 'Invalid JSON');
    }
    if (!changes || typeof changes !== 'object' || Array.isArray(changes))
      throw new RequestError(400, 'Expected preferences');
    const result = await updatePrefs((current) =>
      Object.fromEntries(Object.entries({ ...current, ...changes }).filter(([, v]) => v !== null)),
    );
    res.json(result);
  }),
);
router.get(
  '/api/questions',
  route(async (req, res) => res.json({ questions: await listItems('question', req.query) })),
);
router.get(
  '/api/dashboards',
  route(async (req, res) => res.json({ dashboards: await listItems('dashboard', req.query) })),
);
router.post(
  '/api/dashboards',
  route(async (req, res) => {
    let body;
    try {
      body = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
    } catch {
      throw new RequestError(422, 'Invalid JSON');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new RequestError(422, 'Expected a dashboard');
    return res.json(await createDashboard(body));
  }),
);
for (const [prefix, kind] of [
  ['questions', 'question'],
  ['dashboards', 'dashboard'],
] as const) {
  const item = '/api/' + prefix + '/:id(\\d+)';
  router.get(
    item,
    route(async (req, res) => res.json(await openItem(kind, req.params.id))),
  );
  router.get(
    item + '/versions',
    route(async (req, res) =>
      res.json(await itemHistory(kind, req.params.id, req.get('Accept-Language') ?? '')),
    ),
  );
  router.get(
    item + '/versions/:version(\\d+)',
    route(async (req, res) =>
      res.json(
        await itemHistory(kind, req.params.id, req.get('Accept-Language') ?? '', Number(req.params.version)),
      ),
    ),
  );
  router.put(
    item + '/favorite',
    route(async (req, res) => res.json(await favorite(kind, req.params.id, true))),
  );
  router.delete(
    item + '/favorite',
    route(async (req, res) => res.json(await favorite(kind, req.params.id, false))),
  );
}
router.get(
  '/api/collections',
  route(async (_req, res) => res.json(await collectionList())),
);
router.get(
  '/api/datasets',
  route(async (req, res) => res.json({ datasets: await datasets(req.query) })),
);
router.get(
  '/api/datasets/:id(\\d+)',
  route(async (req, res) => res.json(await dataset(Number(req.params.id)))),
);
router.post('/api/datasets', route(async (req,res) => {
  if (!uploadsAvailable()) throw new RequestError(503, 'File import is unavailable on this server');
  res.json(await upload(req));
}));
function uploadsAvailable() {
  try { require('@duckdb/node-api'); return true; } catch { return false; }
}
router.patch(
  '/api/datasets/:id(\\d+)',
  route(async (req, res) => {
    let changes;
    try {
      changes = JSON.parse(req.body.toString());
    } catch {
      throw new RequestError(422, 'Invalid JSON');
    }
    if (!changes || typeof changes !== 'object' || Array.isArray(changes))
      throw new RequestError(422, 'Expected dataset changes');
    res.json(await changeDataset(Number(req.params.id), changes));
  }),
);
router.delete(
  '/api/datasets/:id(\\d+)',
  route(async (req, res) => res.json(await changeDataset(Number(req.params.id), null))),
);
router.get(
  '/api/connections/:key/values',
  route(async (req, res) =>
    res.json(
      await columnValues(
        source(req.params.key),
        String(req.query.table ?? ''),
        String(req.query.column ?? ''),
        String(req.query.q ?? '').trim(),
        Number(req.query.limit ?? 200),
      ),
    ),
  ),
);
router.get('/api/auth/me', (_req, res) => res.json({ username: 'MBS', role: 'user', email: null }));
router.get('/api/engines', (_req, res) =>
  res.json([
    { name: 'mysql', label: 'MySQL', default_port: 3306, available: true, pip: null, file_based: false },
  ]),
);
router.get('/api/connections', (_req, res) =>
  res.json(
    sources().map((key) => ({
      key,
      label: process.env[key + '_NAME'],
      database: process.env[key + '_NAME'],
      engine: 'mysql',
      id_hints: [],
      source: '',
      editable: false,
    })),
  ),
);
router.get('/api/limits', (_req, res) =>
  res.json({
    max_row_limit: 200,
    max_export_rows: 50000,
    query_default_rows: 2000,
    query_max_rows: 10000,
    max_concurrent_queries: 3,
    federation_source_rows: 100000,
    uploads_enabled: uploadsAvailable(),
    dataset_max_mb: 100,
    dataset_max_rows: 1000000,
  }),
);
router.get(
  '/api/connections/:key/schema',
  route(async (req, res) => res.json(await describe(source(req.params.key)))),
);
router.get(
  '/api/semantic/:key/tables',
  route(async (req, res) => res.json({ tables: await names(source(req.params.key)) })),
);
router.get(
  '/api/connections/:key/tables',
  route(async (req, res) => {
    const key = source(req.params.key);
    const [tables, meta] = await Promise.all([schema(key), names(key)]);
    res.json({
      tables: [...tables].map(([name, cols]) => ({
        name,
        columns: cols.length,
        searchable: cols.filter(textColumn).length,
        ...meta[name],
      })),
    });
  }),
);
router.post(
  '/api/connections/:key/test',
  route(async (req, res) => {
    const key = source(req.params.key);
    try {
      await pool(key).query('SELECT 1');
      res.json({ ok: true });
    } catch {
      res.json({ ok: false, error: 'Could not connect to the database' });
    }
  }),
);
function readInteger(input: unknown, fallback: number, min: number, max: number) {
  const n = Number(input ?? fallback);
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new RequestError(422, 'Invalid page range');
  return n;
}
async function resolveTable(req: Request) {
  const key = source(req.params.key),
    tables = await schema(key),
    table = String(req.query.table ?? '');
  const name = tables.has(table)
    ? table
    : [...tables.keys()].find((k) => k.toLowerCase() === table.toLowerCase());
  if (!name) throw new RequestError(404, 'Unknown table');
  return { key, name, columns: tables.get(name)! };
}
router.get(
  '/api/connections/:key/structure',
  route(async (req, res) => {
    const { name, columns } = await resolveTable(req);
    res.json({
      table: name,
      columns: columns.map((c) => ({
        name: c.name,
        type: c.db_type,
        nullable: Boolean(c.nullable),
        primary_key: Boolean(c.pk),
      })),
    });
  }),
);
function browseFilter(req: Request) {
  const phrase = String(req.query.q ?? '').trim();
  if (phrase.length > 200) throw new RequestError(422, 'Enter up to 200 characters');
  return {
    phrase,
    match_mode: mode(req.query.mode),
    case_sensitive: req.query.case_sensitive === 'true',
    include_numeric: req.query.include_numeric === 'true',
    include_dates: req.query.include_numeric === 'true',
  };
}
function audit(key: Key, action: string, name: string, phrase: string) {
  return pool('NOTES').execute(
    "INSERT INTO mbs_audit_log (ts,username,action,connection,phrase,status) VALUES (?, 'MBS',?,?,?,'ok')",
    [Date.now() / 1000, action, key, (name + (phrase ? ' ~ ' + phrase : '')).slice(0, 200)],
  );
}
router.get(
  '/api/connections/:key/browse',
  route(async (req, res) => {
    const { key, name, columns } = await resolveTable(req),
      filter = browseFilter(req);
    const offset = readInteger(req.query.offset, 0, 0, 10000000),
      limit = Math.min(200, readInteger(req.query.limit, 50, 1, Number.MAX_SAFE_INTEGER));
    const result = await selectRows(
      key,
      name,
      columns,
      filter,
      limit,
      offset,
      String(req.query.sort ?? ''),
      req.query.desc === 'true',
      true,
    );
    if (!offset) await audit(key, 'browse', name, filter.phrase);
    res.json(result);
  }),
);
router.get(
  '/api/connections/:key/export',
  route(async (req, res) => {
    const { key, name, columns } = await resolveTable(req),
      filter = browseFilter(req);
    const delimiter = String(req.query.delimiter ?? ';');
    if (![';', ','].includes(delimiter)) throw new RequestError(422, 'Invalid delimiter');
    const field = (value: unknown) => {
      let s = String(value ?? '');
      if (/^[=+@\-\t\r]/.test(s) && !/^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(s))
        s = "'" + s;
      return /["\r\n]/.test(s) || s.includes(delimiter) ? '"' + s.replaceAll('"', '""') + '"' : s;
    };
    await selectRows(
      key,
      name,
      columns,
      filter,
      1,
      0,
      String(req.query.sort ?? ''),
      req.query.desc === 'true',
      true,
    );
    await audit(key, 'export', name, filter.phrase);
    const conn = await pool(key).getConnection();
    try {
      await conn.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
      for (let offset = 0; offset < 50000 && !res.destroyed; offset += 500) {
        const page = await selectRows(
          key,
          name,
          columns,
          filter,
          500,
          offset,
          String(req.query.sort ?? ''),
          req.query.desc === 'true',
          true,
          false,
          conn,
        );
        if (!offset) {
          res.type('text/csv').attachment(name.replace(/[^A-Za-z0-9._-]/g, '_') + '.csv');
          res.write('\ufeff' + page.columns.map(field).join(delimiter) + '\r\n');
        }
        const chunk = page.rows
          .map((r) => page.columns.map((k) => field(r.values[k])).join(delimiter) + '\r\n')
          .join('');
        if (chunk && !res.write(chunk) && !res.destroyed) {
          await new Promise<void>((resolve) => {
            const resume = () => {
              res.off('drain', resume);
              res.off('close', resume);
              resolve();
            };
            res.once('drain', resume);
            res.once('close', resume);
          });
        }
        if (!page.has_more) break;
      }
      res.end();
    } finally {
      try {
        await conn.rollback();
      } finally {
        conn.release();
      }
    }
  }),
);
router.post(
  '/api/search',
  route(async (req, res) => {
    let body: unknown;
    try {
      body = Buffer.isBuffer(req.body) ? JSON.parse(req.body.toString('utf8')) : req.body;
    } catch {
      throw new RequestError(422, 'Invalid JSON');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body))
      throw new RequestError(422, 'Expected a search request');
    res.status(202).json({ task_id: createTask(options(body as Record<string, unknown>)).task_id });
  }),
);
router.get(
  '/api/search/:id',
  route(async (req, res) => {
    const t = getTask(req.params.id);
    if (!t) throw new RequestError(404, 'Unknown search');
    res.json(t.snapshot(req.query.include_results !== 'false'));
  }),
);
router.delete(
  '/api/search/:id',
  route(async (req, res) => {
    const t = getTask(req.params.id);
    if (!t) throw new RequestError(404, 'Unknown search');
    t.cancelled = true;
    res.json({ status: 'cancelling' });
  }),
);
// The main listener checks the shared MBS session cookie before accepting this socket.
export function searchSocket(id: string, ws: WebSocket) {
  const deadline = setTimeout(() => ws.close(1008), 5000);
  ws.on('error', () => ws.terminate());
  ws.once('close', () => clearTimeout(deadline));
  ws.once('message', (raw) => {
    clearTimeout(deadline);
    try {
      JSON.parse(raw.toString());
    } catch {
      ws.close(1008);
      return;
    }
    const task = getTask(id);
    if (!task) {
      ws.send(JSON.stringify({ status: 'unknown' }));
      ws.close();
      return;
    }
    const send = () => {
      if (ws.readyState !== ws.OPEN) return;
      ws.send(JSON.stringify(task.snapshot(Boolean(task.ended))));
      if (task.ended) ws.close();
    };
    task.changes.on('change', send);
    ws.once('close', () => {
      task.changes.off('change', send);
      if (!task.ended && !task.changes.listenerCount('change')) task.cancelled = true;
    });
    send();
  });
}
