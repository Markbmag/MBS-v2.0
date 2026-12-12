import type { RowDataPacket } from 'mysql2/promise';
import { RequestError, pool, sources } from './workspace-search.cts';
import { collections } from './workspace-catalog.cts';
type Link = {
  kind: 'column' | 'question' | 'metric';
  id?: number;
  connection?: string;
  table?: string;
  column?: string;
};
const fold = (s: string) => s.normalize('NFKC').toLowerCase().replaceAll('ё', 'е');
const parsed = (s: string | null) => (s ? JSON.parse(s) : null);
export async function metrics(connection?: string) {
  const keys = sources().filter((k) => !connection || k === connection);
  if (!keys.length) return [];
  const [rows] = await pool('NOTES').query<RowDataPacket[]>(
    'SELECT * FROM mbs_metrics WHERE archived=0 AND connection IN (?) ORDER BY name',
    [keys],
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    connection: r.connection,
    table: r.table_name,
    definition: parsed(r.definition),
    format: parsed(r.format),
    archived: false,
    slug:
      r.name
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 60) || 'metric_' + r.id,
    updated_at: r.updated_at,
    updated_by: r.updated_by,
    translations: parsed(r.translations),
  }));
}
export async function glossary(q: string, archived: boolean) {
  if (archived) throw new RequestError(403, 'Only an administrator can do this');
  if (q.length > 200) throw new RequestError(422, 'Enter up to 200 characters');
  const db = pool('NOTES');
  const [terms] = await db.query<RowDataPacket[]>('SELECT * FROM mbs_glossary_terms WHERE archived=0');
  if (!terms.length) return [];
  const allowed = new Set<string>(sources());
  const [visible, measures, [questions], [fields]] = await Promise.all([
    collections(),
    metrics(),
    db.query<RowDataPacket[]>(
      'SELECT id,name,collection_id,verified_by,verified_at FROM mbs_questions WHERE archived=0',
    ),
    db.query<RowDataPacket[]>(
      'SELECT connection,table_name,column_name,display_name,translations FROM mbs_field_metadata',
    ),
  ]);
  const questionNames = new Map(questions.filter((r) => visible.has(r.collection_id)).map((r) => [r.id, r]));
  const metricNames = new Map(measures.map((m) => [m.id, m]));
  const labels = new Map(fields.map((r) => [JSON.stringify([r.connection, r.table_name, r.column_name]), r]));
  function resolve(link: Link) {
    if (link.kind === 'question') {
      const r = questionNames.get(link.id);
      if (r)
        return {
          ...link,
          name: r.name,
          verified: r.verified_by ? { by: r.verified_by, at: r.verified_at } : null,
        };
    }
    if (link.kind === 'metric') {
      const m = metricNames.get(link.id);
      if (m) return { ...link, name: m.name, connection: m.connection, translations: m.translations };
    }
    if (link.kind === 'column' && allowed.has(link.connection)) {
      const f = labels.get(JSON.stringify([link.connection, link.table, link.column]));
      return { ...link, display_name: f?.display_name ?? null, translations: parsed(f?.translations) };
    }
    return null;
  }
  const words = fold(q).split(/\s+/).filter(Boolean),
    phrase = words.join(' ');
  return terms
    .flatMap((r) => {
      const translations = parsed(r.translations) ?? {},
        synonyms: string[] = parsed(r.synonyms) ?? [];
      const tr = Object.values(translations) as { term?: string; definition?: string }[];
      const names = [r.term, ...synonyms, ...tr.map((x) => x.term || '')].filter(Boolean).map(fold);
      const hay = [...names, fold(r.definition), ...tr.map((x) => fold(x.definition || ''))].join('\n');
      if (!words.every((w) => hay.includes(w))) return [];
      const rank =
        !words.length || names.includes(phrase)
          ? 0
          : names.some((n) => n.includes(phrase))
            ? 1
            : words.every((w) => names.some((n) => n.includes(w)))
              ? 2
              : 3;
      return [
        {
          rank,
          key: fold(r.term),
          term: {
            ...r,
            translations,
            synonyms,
            archived: false,
            related: (parsed(r.related) ?? []).map(resolve).filter(Boolean),
          },
        },
      ];
    })
    .sort((a, b) => a.rank - b.rank || a.key.localeCompare(b.key))
    .map((x) => x.term);
}
