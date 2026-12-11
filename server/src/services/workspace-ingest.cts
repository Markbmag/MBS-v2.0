import { parentPort, workerData } from 'node:worker_threads';
import fs = require('node:fs/promises');
import path = require('node:path');
import type { DuckDBConnection } from '@duckdb/node-api';
import { Workbook } from 'exceljs';
type Format = 'csv' | 'xlsx' | 'parquet';
export interface ImportOptions {
  src: string;
  target: string;
  format: Format;
  delimiter: string;
  encoding: string;
  header: boolean;
  number_format: string;
  sheet?: string;
}
const delimiters = new Map([
  ['comma', ','],
  ['semicolon', ';'],
  ['tab', '\t'],
  ['pipe', '|'],
]);
const literal = (s: string) => "'" + s.replaceAll("'", "''") + "'";
const quote = (s: string) => '"' + s.replaceAll('"', '""') + '"';
function encodingOf(raw: Buffer) {
  if ((raw[0] === 255 && raw[1] === 254) || (raw[0] === 254 && raw[1] === 255)) return 'utf-16';
  if (require('node:buffer').isUtf8(raw)) return 'utf-8';
  const words = (
    new TextDecoder('windows-1251').decode(raw.subarray(0, 262144)).match(/\p{L}+/gu) ?? []
  ).filter((w) => /[^\x00-\x7f]/.test(w));
  return words.length && words.filter((w) => /^\p{Script=Cyrillic}+$/u.test(w)).length >= words.length * 0.6
    ? 'windows-1251'
    : 'windows-1252';
}
function numberFormat(text: string, sep: string | undefined) {
  const lines = text.slice(0, 262144).split(/\r?\n/).filter(Boolean).slice(0, 500);
  if (!lines.length) return 'point';
  const count = (d: string) => lines[0].split(d).length;
  const delimiter = sep ?? [',', ';', '\t', '|'].sort((a, b) => count(b) - count(a))[0];
  if (delimiter !== ';') return 'point';
  const cells = lines.flatMap((line) => line.split(';').map((c) => c.trim().replace(/^"|"$/g, '').trim()));
  return cells.some((c) => /^[-+]?(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?|\d+,\d+)$/.test(c)) &&
    !cells.some((c) => /^[-+]?\d+\.\d+$/.test(c))
    ? 'comma'
    : 'point';
}
function unique(names: string[]) {
  const seen = new Set<string>();
  return names.map((raw, i) => {
    const base = raw.trim().slice(0, 128) || 'column_' + (i + 1);
    let name = base,
      n = 2;
    while (seen.has(name.toLowerCase())) name = base + '_' + n++;
    seen.add(name.toLowerCase());
    return name;
  });
}
function simple(type: string) {
  if (type.endsWith(']') || /^(STRUCT|MAP|UNION|JSON)/.test(type)) return 'complex';
  if (/^(U?(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT)|DECIMAL|DOUBLE|FLOAT|REAL|NUMERIC)/.test(type))
    return 'number';
  if (type === 'BOOLEAN') return 'boolean';
  if (type.startsWith('TIMESTAMP')) return 'datetime';
  if (type === 'DATE') return 'date';
  if (type.startsWith('TIME')) return 'time';
  if (/^(VARCHAR|UUID|INTERVAL|BIT|ENUM)/.test(type)) return 'string';
  return 'complex';
}
function excelValue(value: unknown): string | number | Date | boolean | null {
  if (value == null) return null;
  if (value instanceof Date || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.trim() || null;
  if (typeof value === 'object') {
    if ('result' in value) return excelValue(value.result);
    if ('formula' in value || 'sharedFormula' in value) return null;
    if ('text' in value) return String(value.text);
    if ('error' in value) return String(value.error);
    if ('richText' in value && Array.isArray(value.richText))
      return value.richText.map((t) => t.text).join('');
  }
  return null;
}
async function fromExcel(conn: DuckDBConnection, o: ImportOptions, temp: string) {
  const book = new Workbook();
  await book.xlsx.readFile(o.src);
  const sheet = o.sheet ? book.getWorksheet(o.sheet) : book.worksheets[0];
  if (!sheet) throw new Error('Worksheet not found');
  const headers: string[] = [],
    types: (string | undefined)[] = [];
  let first = true,
    count = 0,
    width = 0;
  const file = await fs.open(temp, 'wx');
  let chunk = '';
  try {
    for (let n = 1; n <= sheet.rowCount; n++) {
      const row = sheet.getRow(n),
        cells = Array.from({ length: row.cellCount }, (_, i) => excelValue(row.getCell(i + 1).value));
      while (cells.length && cells.at(-1) == null) cells.pop();
      if (!cells.length) continue;
      width = Math.max(width, cells.length);
      if (first && o.header) {
        headers.push(...cells.map((v) => String(v ?? '')));
        first = false;
        continue;
      }
      first = false;
      if (++count > 1000000) throw new Error('The worksheet exceeds one million rows');
      const fields = cells.map((v, i) => {
        if (v == null) return '';
        const t =
          v instanceof Date
            ? v.toISOString().endsWith('T00:00:00.000Z')
              ? 'DATE'
              : 'TIMESTAMP'
            : typeof v === 'number'
              ? Number.isSafeInteger(v)
                ? 'BIGINT'
                : 'DOUBLE'
              : typeof v === 'boolean'
                ? 'BOOLEAN'
                : 'VARCHAR';
        const prev = types[i];
        if (!prev || prev === t) types[i] = t;
        else if ([prev, t].every((k) => ['BIGINT', 'DOUBLE'].includes(k))) types[i] = 'DOUBLE';
        else if ([prev, t].every((k) => ['DATE', 'TIMESTAMP'].includes(k))) types[i] = 'TIMESTAMP';
        else types[i] = 'VARCHAR';
        const text =
          v instanceof Date
            ? t === 'DATE'
              ? v.toISOString().slice(0, 10)
              : v.toISOString().replace('T', ' ').replace('Z', '')
            : String(v);
        return '"' + text.replaceAll('"', '""') + '"';
      });
      chunk += fields.join(',') + '\n';
      if (chunk.length > 65536) {
        await file.writeFile(chunk);
        chunk = '';
      }
    }
    await file.writeFile(chunk);
  } finally {
    await file.close();
  }
  if (!count) throw new Error('The worksheet has no data rows');
  const names = unique(Array.from({ length: width }, (_, i) => headers[i] ?? ''));
  const columns = names.map((n, i) => literal(n) + ':' + literal(types[i] ?? 'VARCHAR')).join(',');
  await conn.run(
    'CREATE TABLE data AS SELECT * FROM read_csv(' +
      literal(temp) +
      ",delim=',',header=false,null_padding=true,parallel=false,columns={" +
      columns +
      '})',
  );
}
export async function ingest(o: ImportOptions) {
  const { DuckDBInstance } = require('@duckdb/node-api') as typeof import('@duckdb/node-api');
  const instance = await DuckDBInstance.create(':memory:', {
    threads: '2',
    memory_limit: '512MB',
    temp_directory: '',
    autoinstall_known_extensions: 'false',
    autoload_known_extensions: 'false',
  });
  const conn = await instance.connect(),
    temp = o.src + '.utf8.csv';
  const read_as: Record<string, string> = {};
  try {
    if (o.format === 'xlsx') await fromExcel(conn, o, temp);
    else if (o.format === 'parquet')
      await conn.run('CREATE TABLE data AS SELECT * FROM read_parquet(' + literal(o.src) + ') LIMIT 1000001');
    else {
      const raw = await fs.readFile(o.src);
      const encoding = o.encoding === 'auto' ? encodingOf(raw) : o.encoding;
      const decoder =
        encoding === 'utf-16' && raw[0] === 254 ? 'utf-16be' : encoding === 'latin-1' ? null : encoding;
      let text = decoder
        ? new TextDecoder(decoder, { fatal: encoding.startsWith('utf') }).decode(raw)
        : raw.toString('latin1');
      const delimiter = delimiters.get(o.delimiter);
      const format = o.number_format === 'auto' ? numberFormat(text, delimiter) : o.number_format;
      Object.assign(read_as, { encoding, number_format: format });
      if (format === 'comma') text = text.replace(/(?<=\d)[\u00a0\u202f](?=\d)/g, ' ');
      await fs.writeFile(temp, text);
      const args = [
        literal(temp),
        'auto_detect=true',
        'sample_size=-1',
        'null_padding=true',
        'parallel=false',
        'header=' + o.header,
      ];
      if (delimiter) args.push('delim=' + literal(delimiter));
      if (format === 'comma') args.push("decimal_separator=','", "thousands=' '");
      await conn.run('CREATE TABLE data AS SELECT * FROM read_csv(' + args.join(',') + ') LIMIT 1000001');
    }
    const countResult = await conn.runAndReadAll('SELECT count(*) FROM data');
    const count = Number(countResult.getRows()[0][0]);
    if (!count || count > 1000000)
      throw new Error(count ? 'The file exceeds one million rows' : 'The file has no data rows');
    const fields = (await conn.runAndReadAll('DESCRIBE data')).getRowObjectsJson() as {
      column_name: string;
      column_type: string;
    }[];
    const names = unique(fields.map((f) => f.column_name));
    const columns = fields.map((f, i) => ({
      name: names[i],
      type: simple(f.column_type) === 'complex' ? 'string' : simple(f.column_type),
    }));
    const projection = fields.map(
      (f, i) =>
        (simple(f.column_type) === 'complex'
          ? 'CAST(' + quote(f.column_name) + ' AS VARCHAR)'
          : quote(f.column_name)) +
        ' AS ' +
        quote(names[i]),
    );
    await conn.run(
      'COPY (SELECT ' +
        projection.join(',') +
        ' FROM data) TO ' +
        literal(o.target) +
        ' (FORMAT PARQUET,COMPRESSION ZSTD)',
    );
    return { columns, row_count: count, size_bytes: (await fs.stat(o.target)).size, read_as };
  } finally {
    conn.closeSync();
    instance.closeSync();
    await fs.rm(temp, { force: true });
  }
}
// Spreadsheet parsing and conversion run outside the MBS listener.
if (parentPort && workerData?.job === 'dataset') {
  ingest(workerData.options).then(
    (result) => parentPort!.postMessage({ result }),
    (err) => {
      let message = String(err.message).split('\n')[0];
      for (const p of [
        workerData.options.src,
        workerData.options.target,
        path.dirname(workerData.options.src),
      ])
        message = message.replaceAll(p, 'file');
      parentPort!.postMessage({ error: message.slice(0, 350) });
    },
  );
}
