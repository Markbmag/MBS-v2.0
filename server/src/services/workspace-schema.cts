import type { RowDataPacket } from 'mysql2/promise';
import { schema, pool, textColumn, RequestError } from './workspace-search.cts';
import type { Key, Column } from './workspace-search.cts';
const json = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v);
export async function tableNames(key: Key) {
  const [rows] = await pool('NOTES').execute<RowDataPacket[]>(
    'SELECT table_name,display_name,description,translations FROM mbs_table_metadata WHERE connection=?',
    [key],
  );
  return Object.fromEntries(
    rows.map(({ table_name, display_name, description, translations }) => [
      table_name,
      { display_name, description, translations: json(translations) },
    ]),
  );
}
function kind(c: Column) {
  if (textColumn(c)) return 'string';
  if (/int|decimal|float|double|year/.test(c.data_type)) return 'number';
  if (['datetime', 'timestamp'].includes(c.data_type)) return 'datetime';
  if (['date', 'time', 'json'].includes(c.data_type)) return c.data_type;
  return /binary|blob/.test(c.data_type) ? 'binary' : 'unknown';
}
interface Relation {
  from_table: string;
  from_columns: string[];
  to_table: string;
  to_columns: string[];
  manual: boolean;
}
export async function describe(key: Key) {
  const [tables, names, [foreign], [manual], [metadata]] = await Promise.all([
    schema(key),
    tableNames(key),
    pool(key).query<
      RowDataPacket[]
    >(`SELECT TABLE_NAME t,COLUMN_NAME c,REFERENCED_TABLE_NAME rt,REFERENCED_COLUMN_NAME rc,CONSTRAINT_NAME fk
      FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA=DATABASE() AND REFERENCED_TABLE_SCHEMA=DATABASE()
      ORDER BY TABLE_NAME,CONSTRAINT_NAME,ORDINAL_POSITION`),
    pool('NOTES').execute<RowDataPacket[]>(
      'SELECT from_table,from_columns,to_table,to_columns FROM mbs_relationships WHERE connection=? ORDER BY id',
      [key],
    ),
    pool('NOTES').execute<RowDataPacket[]>('SELECT * FROM mbs_field_metadata WHERE connection=?', [key]),
  ]);
  const physical = new Map<string, Relation>();
  for (const f of foreign) {
    const id = JSON.stringify([f.t, f.fk]);
    if (!physical.has(id))
      physical.set(id, { from_table: f.t, to_table: f.rt, from_columns: [], to_columns: [], manual: false });
    physical.get(id)!.from_columns.push(f.c);
    physical.get(id)!.to_columns.push(f.rc);
  }
  const rels = new Map<string, Relation>();
  for (const r of [
    ...physical.values(),
    ...manual.map((r) => ({
      from_table: r.from_table,
      to_table: r.to_table,
      from_columns: json(r.from_columns),
      to_columns: json(r.to_columns),
      manual: true,
    })),
  ]) {
    if (
      tables.has(r.from_table) &&
      tables.has(r.to_table) &&
      r.from_columns.length &&
      r.from_columns.length === r.to_columns.length
    )
      rels.set(JSON.stringify([r.from_table, r.from_columns, r.to_table, r.to_columns]), r);
  }
  const relationships = [...rels.values()];
  const meta = new Map(metadata.map((c) => [JSON.stringify([c.table_name, c.column_name]), c]));
  const fields = (table: string, column: string) => meta.get(JSON.stringify([table, column]));
  const references = new Map<string, { table: string; column: string; suggestion?: string }>();
  for (const r of relationships) {
    const candidates = tables.get(r.to_table)!.filter((c) => {
      const m = fields(r.to_table, c.name);
      return textColumn(c) && !m?.hidden && !m?.parse_as_date && c.name !== r.to_columns[0];
    });
    let suggestion: string | undefined;
    if (r.from_columns.length === 1) {
      for (const rule of [
        (c: Column) => fields(r.to_table, c.name)?.semantic_type === 'name',
        (c: Column) => /^(name|title|label|display_name|full_name)$/i.test(c.name),
        (c: Column) => /(name|title)$/i.test(c.name),
        (c: Column) => /code$/i.test(c.name),
        (c: Column) => /(number|_no)$/i.test(c.name),
      ]) {
        const hits = candidates.filter(rule);
        if (hits.length) {
          if (hits.length === 1) suggestion = hits[0].name;
          break;
        }
      }
    }
    r.from_columns.forEach((c, i) => {
      const id = JSON.stringify([r.from_table, c]);
      if (!references.has(id)) references.set(id, { table: r.to_table, column: r.to_columns[i], suggestion });
    });
  }
  return {
    connection: key,
    version: 2,
    relationships,
    tables: [...tables].map(([name, cols]) => ({
      name,
      ...names[name],
      primary_key: cols.filter((c) => c.pk).map((c) => c.name),
      columns: cols.map((c) => {
        const m = fields(name, c.name),
          target = references.get(JSON.stringify([name, c.name]));
        const fieldFormat = json(m?.format) ?? {};
        const { label_column, ...format } = fieldFormat;
        return {
          name: c.name,
          type: m?.parse_as_date ? 'datetime' : kind(c),
          db_type: c.db_type,
          nullable: !!c.nullable,
          primary_key: !!c.pk,
          foreign_key: target ? { table: target.table, column: target.column } : null,
          ...(target?.suggestion ? { suggested_label: target.suggestion } : {}),
          ...(m
            ? {
                display_name: m.display_name,
                description: m.description,
                semantic_type: m.semantic_type,
                hidden: !!m.hidden,
                parse_as_date: !!m.parse_as_date,
                label_column: label_column ?? null,
                format: Object.keys(format).length ? format : null,
                translations: json(m.translations),
              }
            : {}),
        };
      }),
    })),
  };
}

type ValueColumn = {
  name: string;
  type: string;
  db_type: string;
  label_column?: string;
  suggested_label?: string;
};
type ValueTable = { name: string; columns: ValueColumn[] };
const cache = new Map<
  string,
  { time: number; data: { values: Record<string, unknown>[]; label: unknown; truncated: boolean } }
>();
export async function columnValues(
  key: Key,
  tableName: string,
  columnName: string,
  phrase: string,
  limit: number,
) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || phrase.length > 200)
    throw new RequestError(422, 'Invalid value list request');
  const graph = await describe(key);
  const named = <T extends { name: string }>(items: T[], n: string) =>
    items.find((i) => i.name === n) ?? items.find((i) => i.name.toLowerCase() === n.toLowerCase());
  const table = named(graph.tables as ValueTable[], tableName),
    col = table && named(table.columns, columnName);
  if (!col) throw new RequestError(404, 'Unknown table or column');
  if (!['number', 'string', 'boolean', 'unknown'].includes(col.type))
    throw new RequestError(400, 'This column does not support a list of values');
  const fk = graph.relationships.find(
    (r) => r.from_table === table.name && r.from_columns.length === 1 && r.from_columns[0] === col.name,
  );
  const to = fk ? named(graph.tables as ValueTable[], fk.to_table) : undefined;
  const target = to && fk && named(to.columns, fk.to_columns[0]);
  const labelName = col.label_column || col.suggested_label;
  const labelCol = labelName && to ? named(to.columns, labelName) : undefined;
  const link =
    target && labelCol && target.name !== labelCol.name
      ? { table: to.name, key: target.name, label: labelCol.name }
      : null;
  const cacheKey = JSON.stringify([key, table.name, col.name, phrase, limit, link]);
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.time < 60000) return { ...hit.data, cached: true };
  const ident = (s: string) => '`' + s.replaceAll('`', '``') + '`';
  const expr = 'src.' + ident(col.name),
    label = link ? 'ref.' + ident(link.label) : null;
  const conditions: string[] = [],
    params: string[] = [];
  if (phrase) {
    const pattern = '%' + phrase.replace(/[!%_]/g, '!$&') + '%';
    if (['string', 'unknown'].includes(col.type)) {
      conditions.push('LOWER(' + expr + ") LIKE LOWER(?) ESCAPE '!'");
      params.push(pattern);
    } else if (col.type === 'number' && /^[+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(phrase)) {
      conditions.push(expr + '=?');
      params.push(phrase.replace(',', '.'));
    }
    if (label && ['string', 'unknown'].includes(labelCol.type)) {
      conditions.push('LOWER(' + label + ") LIKE LOWER(?) ESCAPE '!'");
      params.push(pattern);
    }
    if (!conditions.length) return { values: [], label: link, truncated: false, cached: false };
  }
  const valueExpr = col.db_type.toLowerCase().startsWith('bigint') ? 'CAST(' + expr + ' AS CHAR)' : expr;
  const sql =
    'SELECT /*+ MAX_EXECUTION_TIME(20000) */ ' +
    valueExpr +
    ' AS value,' +
    (label ? label + ' AS label,' : '') +
    'COUNT(*) AS count FROM ' +
    ident(table.name) +
    ' src ' +
    (link ? 'LEFT JOIN ' + ident(link.table) + ' ref ON ' + expr + '=ref.' + ident(link.key) : '') +
    ' WHERE ' +
    expr +
    ' IS NOT NULL' +
    (conditions.length ? ' AND (' + conditions.join(' OR ') + ')' : '') +
    ' GROUP BY ' +
    expr +
    (label ? ',' + label : '') +
    ' ORDER BY count DESC,' +
    expr +
    ' ASC LIMIT ' +
    (limit + 1);
  const [values] = await pool(key).execute<RowDataPacket[]>(sql, params);
  const data = {
    values: values.slice(0, limit).map((r) => ({ ...r, count: Number(r.count) })),
    label: link,
    truncated: values.length > limit,
  };
  if (cache.size >= 256) cache.delete(cache.keys().next().value);
  if (Buffer.byteLength(JSON.stringify(data)) <= 65536) cache.set(cacheKey, { time: Date.now(), data });
  if (!phrase)
    await pool('NOTES').execute(
      "INSERT INTO mbs_audit_log(ts,username,action,connection,phrase,status) VALUES (?,'MBS','values',?,?,'ok')",
      [Date.now() / 1000, key, (table.name + '.' + col.name).slice(0, 200)],
    );
  return { ...data, cached: false };
}
