import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { minimatch } from 'minimatch';

const pools = {
  DB: 'pool',
  MES: 'mesPool',
  LES: 'lesPool',
  NOTES: 'notesPool',
  BMS: 'bmsPool',
  HUNTERWA: 'hunterwaPool',
} as const;
export type Key = keyof typeof pools;
export const sources = () =>
  (Object.keys(pools) as Key[]).filter((key) => process.env[key + '_HOST'] && process.env[key + '_NAME']);
export function pool(key: Key): Pool {
  return require('../../db')[pools[key]];
}
export class RequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export function source(key: unknown): Key {
  if (!sources().includes(key as Key)) throw new RequestError(404, 'Unknown connection');
  return key as Key;
}
type MatchMode = 'contains' | 'starts_with' | 'exact';
export interface Filter {
  phrase: string;
  match_mode: MatchMode;
  case_sensitive: boolean;
  include_numeric: boolean;
  include_dates: boolean;
}
interface Options extends Filter {
  connection: Key;
  row_limit: number;
  tables: string[];
  include_tables: string[];
  exclude_tables: string[];
}
export interface Column extends RowDataPacket {
  table_name: string;
  name: string;
  data_type: string;
  db_type: string;
  nullable: number;
  pk: number;
}
type Row = Record<string, unknown>;
export function mode(value: unknown): MatchMode {
  if (value === undefined) return 'contains';
  if (value === 'contains' || value === 'starts_with' || value === 'exact') return value;
  throw new RequestError(422, 'Unknown match mode');
}
function list(value: unknown): string[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.length > 5000 ||
    !value.every((t) => typeof t === 'string' && t.length <= 255)
  )
    throw new RequestError(422, 'Invalid table filter');
  return value;
}
export function options(body: Record<string, unknown>): Options {
  const phrase = typeof body.phrase === 'string' ? body.phrase.trim() : '';
  if (!phrase || phrase.length > 200) throw new RequestError(422, 'Enter 1 to 200 characters');
  const rowLimit = Number(body.row_limit ?? 10);
  if (!Number.isSafeInteger(rowLimit) || rowLimit < 1) throw new RequestError(422, 'Invalid row limit');
  const connection = source(body.connection);
  if (body.schema_name && body.schema_name !== process.env[connection + '_NAME'])
    throw new RequestError(422, 'Unknown schema');
  return {
    connection,
    phrase,
    row_limit: Math.min(200, rowLimit),
    match_mode: mode(body.match_mode),
    case_sensitive: body.case_sensitive === true,
    include_numeric: body.include_numeric === true,
    include_dates: body.include_dates === true,
    tables: list(body.tables),
    include_tables: list(body.include_tables),
    exclude_tables: list(body.exclude_tables),
  };
}
export async function schema(key: Key): Promise<Map<string, Column[]>> {
  const [rows] = await pool(key).query<
    Column[]
  >(`SELECT TABLE_NAME AS table_name, COLUMN_NAME AS name, DATA_TYPE AS data_type,
    COLUMN_TYPE AS db_type, IS_NULLABLE='YES' AS nullable, COLUMN_KEY='PRI' AS pk
    FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,ORDINAL_POSITION`);
  const tables = new Map<string, Column[]>();
  for (const col of rows) {
    if (!tables.has(col.table_name)) tables.set(col.table_name, []);
    tables.get(col.table_name)!.push(col);
  }
  return tables;
}
export const textColumn = (c: Column) =>
  /^(?:char|varchar|(?:tiny|medium|long)?text|enum|set)$/.test(c.data_type);
const isBinary = (c: Column) => /binary|blob|geometry|point|polygon|linestring|^bit$/.test(c.data_type);
const quote = (s: string) => '`' + s.replaceAll('`', '``') + '`';
function eligible(c: Column, f: Filter) {
  return (
    textColumn(c) ||
    (f.include_numeric &&
      /^[+-]?[\d\s.,]+$/.test(f.phrase) &&
      /^(?:tinyint|smallint|mediumint|int|bigint|decimal|float|double|year)$/.test(c.data_type)) ||
    (f.include_dates &&
      /^[\d\-:./T\s]+$/.test(f.phrase) &&
      /^(?:date|datetime|timestamp|time)$/.test(c.data_type))
  );
}
function matched(row: Row, f: Filter) {
  const normal = (v: unknown) => (f.case_sensitive ? String(v) : String(v).toLowerCase());
  const phrase = normal(f.phrase);
  return Object.keys(row).filter((k) => {
    if (row[k] == null) return false;
    const value = normal(row[k]);
    return f.match_mode === 'exact'
      ? value === phrase
      : f.match_mode === 'starts_with'
        ? value.startsWith(phrase)
        : value.includes(phrase);
  });
}
export async function selectRows(
  key: Key,
  table: string,
  columns: Column[],
  filter: Filter,
  limit: number,
  offset = 0,
  sort = '',
  desc = false,
  browse = false,
  clip = true,
  reader: Pick<Pool, 'execute'> = pool(key),
) {
  const selected = columns.filter((c) => !isBinary(c)),
    names = selected.map((c) => c.name);
  const searchable = columns.filter((c) => eligible(c, filter));
  const result = {
    table,
    columns: names,
    omitted: columns.filter(isBinary).map((c) => c.name),
    rows: [] as { values: Row; matched: string[] }[],
    has_more: false,
    offset,
    limit,
    sort: names.includes(sort) ? sort : null,
    descending: names.includes(sort) && desc,
    note: null as string | null,
  };
  if (!selected.length || (filter.phrase && !searchable.length)) {
    result.note = selected.length
      ? "None of this table's columns can be searched for this phrase."
      : 'This table only has binary columns, which are not shown.';
    return result;
  }
  const exact = filter.match_mode === 'exact';
  const phrase = filter.phrase.replace(/[!%_]/g, '!$&');
  const param = exact ? filter.phrase : (filter.match_mode === 'starts_with' ? '' : '%') + phrase + '%';
  const condition = searchable.map((c) => {
    const col = 'CONVERT(' + quote(c.name) + ' USING utf8mb4)';
    const expr = filter.case_sensitive ? 'BINARY ' + col : 'BINARY LOWER(' + col + ')';
    const val = filter.case_sensitive ? '?' : 'LOWER(?)';
    return expr + (exact ? ' = ' + val : ' LIKE ' + val + " ESCAPE '!'");
  });
  const primary = selected.filter((c) => c.pk).map((c) => c.name);
  const order = result.sort ? [result.sort] : primary.length ? primary : names.slice(0, 1);
  // Table and column identifiers are resolved from information_schema by the caller.
  const projection = selected.map((c) => {
    const name = quote(c.name);
    if (c.data_type === 'bigint') return 'CAST(' + name + ' AS CHAR) AS ' + name;
    if (clip && (textColumn(c) || c.data_type === 'json')) return 'LEFT(' + name + ',10001) AS ' + name;
    return name;
  });
  const sql =
    'SELECT /*+ MAX_EXECUTION_TIME(20000) */ ' +
    projection.join(',') +
    ' FROM ' +
    quote(table) +
    (filter.phrase ? ' WHERE ' + condition.join(' OR ') : '') +
    (browse
      ? ' ORDER BY ' + order.map((k) => quote(k) + (result.descending ? ' DESC' : ' ASC')).join(',')
      : '') +
    ' LIMIT ' +
    (limit + 1) +
    ' OFFSET ' +
    offset;
  const [rows] = await reader.execute<RowDataPacket[]>(sql, filter.phrase ? condition.map(() => param) : []);
  result.has_more = rows.length > limit;
  const bigInts = new Set(selected.filter((c) => c.data_type === 'bigint').map((c) => c.name));
  result.rows = rows.slice(0, limit).map((raw) => {
    const values = Object.fromEntries(
      Object.entries(raw).map(([k, v]) => {
        const value =
          bigInts.has(k) && v != null && Number.isSafeInteger(Number(v))
            ? Number(v)
            : v !== null && typeof v === 'object'
              ? JSON.stringify(v)
              : v;
        return [
          k,
          clip && typeof value === 'string' && value.length > 10000 ? value.slice(0, 10000) + '…' : value,
        ];
      }),
    );
    return { values, matched: filter.phrase ? matched(values, filter) : [] };
  });
  return result;
}
interface Hit {
  table: string;
  row: Row;
  cols: string[];
  matched_columns: string[];
  id_column: string | null;
}
export class Task {
  readonly task_id = randomUUID();
  readonly created = Date.now();
  ended = 0;
  cancelled = false;
  total = 0;
  processed = 0;
  found = 0;
  skipped = 0;
  results_capped = false;
  status = 'pending';
  message: string | null = null;
  errors: { table: string; error: string }[] = [];
  truncated_tables: string[] = [];
  results: Hit[] = [];
  resultBytes = 0;
  readonly changes = new EventEmitter();
  constructor(readonly opts: Options) {}
  snapshot(includeResults: boolean) {
    return {
      task_id: this.task_id,
      connection: this.opts.connection,
      phrase: this.opts.phrase,
      status: this.status,
      message: this.message,
      total: this.total,
      processed: this.processed,
      found: this.found,
      skipped: this.skipped,
      error_count: this.errors.length,
      errors: this.errors,
      truncated_tables: this.truncated_tables,
      results_capped: this.results_capped,
      elapsed_sec: ((this.ended || Date.now()) - this.created) / 1000,
      ...(includeResults && this.ended ? { results: this.results } : {}),
    };
  }
}
const tasks = new Map<string, Task>();
export const getTask = (id: string) => tasks.get(id);
export function createTask(opts: Options) {
  for (const [id, t] of tasks) if (t.ended && Date.now() - t.ended > 3600000) tasks.delete(id);
  if ([...tasks.values()].filter((t) => !t.ended).length >= 3)
    throw new RequestError(429, 'Three searches are already running');
  if (tasks.size >= 200)
    for (const [id, t] of tasks)
      if (t.ended) {
        tasks.delete(id);
        break;
      }
  const task = new Task(opts);
  tasks.set(task.task_id, task);
  void run(task);
  return task;
}
async function run(task: Task) {
  const opts = task.opts;
  let audit: number | undefined;
  try {
    const [record] = await pool('NOTES').execute<ResultSetHeader>(
      "INSERT INTO mbs_audit_log (ts,username,action,connection,phrase,options,status) VALUES (?, 'MBS','search',?,?,?,'running')",
      [task.created / 1000, opts.connection, opts.phrase, JSON.stringify(opts)],
    );
    audit = record.insertId;
    const tables = await schema(opts.connection);
    const patterns = (name: string, pats: string[]) =>
      pats.some((p) =>
        minimatch(name, p, {
          nocase: true,
          dot: true,
          nobrace: true,
          noext: true,
          nocomment: true,
          nonegate: true,
        }),
      );
    const exact = new Set(opts.tables.map((t) => t.toLowerCase()));
    const selected = [...tables].filter(
      ([n]) =>
        (!exact.size || exact.has(n.toLowerCase())) &&
        (!opts.include_tables.length || patterns(n, opts.include_tables)) &&
        !patterns(n, opts.exclude_tables),
    );
    task.total = selected.length;
    task.status = 'running';
    const queue = selected.values();
    async function worker() {
      for (const [table, cols] of queue) {
        if (task.cancelled) break;
        try {
          const batch = await selectRows(opts.connection, table, cols, opts, opts.row_limit);
          if (batch.note) task.skipped++;
          if (batch.has_more) task.truncated_tables.push(table);
          task.found += batch.rows.length;
          for (const row of batch.rows) {
            if (task.results.length >= 1000) {
              task.results_capped = true;
              break;
            }
            const id = ['vin', 'serial', 'id']
              .map((h) =>
                batch.columns.find(
                  (k) => k.toLowerCase().includes(h) && row.values[k] != null && row.values[k] !== '',
                ),
              )
              .find(Boolean);
            const hit: Hit = {
              table,
              row: row.values,
              cols: batch.columns,
              matched_columns: row.matched,
              id_column: id ?? null,
            };
            const size = Buffer.byteLength(JSON.stringify(hit));
            if (task.resultBytes + size > 12 * 1024 * 1024) {
              task.results_capped = true;
              break;
            }
            task.results.push(hit);
            task.resultBytes += size;
          }
        } catch {
          task.errors.push({ table, error: 'Could not read the table' });
        }
        task.processed++;
        task.changes.emit('change');
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, selected.length) }, worker));
    task.status = task.cancelled ? 'cancelled' : 'completed';
  } catch {
    task.status = 'error';
    task.message = audit ? 'Could not read the database structure' : 'Could not start the search in NOTES';
  } finally {
    task.ended = Date.now();
    // Bound retained results across all clients sharing the MBS identity.
    let bytes = [...tasks.values()].reduce((sum, t) => sum + t.resultBytes, 0);
    for (const [id, old] of tasks) {
      if (bytes <= 64 * 1024 * 1024) break;
      if (old !== task && old.ended) {
        tasks.delete(id);
        bytes -= old.resultBytes;
      }
    }
    const expiry = setTimeout(() => tasks.delete(task.task_id), 3600000);
    expiry.unref();
    task.changes.emit('change');
    if (audit)
      await pool('NOTES')
        .execute('UPDATE mbs_audit_log SET status=?,found=?,error_count=?,duration_sec=? WHERE id=?', [
          task.status,
          task.found,
          task.errors.length,
          (task.ended - task.created) / 1000,
          audit,
        ])
        .catch(() => console.warn('[MBS Search] Could not update the search audit record'));
  }
}
