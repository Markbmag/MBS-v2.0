import { historySummary } from './workspace-history.cts';
import type { Pool, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { RequestError, pool } from './workspace-search.cts';

const steps = ['open_dashboard', 'change_filter', 'find_record', 'ask_question', 'save_question'];
type Kind = 'question' | 'dashboard';
async function rows(sql: string, args: unknown[] = []) {
  return (await pool('NOTES').query<RowDataPacket[]>(sql, args))[0];
}
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function readJson(s: unknown) {
  try {
    return typeof s === 'string' ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}
export async function prefs() {
  const [user] = await rows('SELECT prefs FROM mbs_users WHERE id=1');
  return readJson(user?.prefs) ?? {};
}
export async function updatePrefs(change: (before: Record<string, unknown>) => Record<string, unknown>) {
  const conn = await pool('NOTES').getConnection();
  try {
    await conn.beginTransaction();
    const [users] = await conn.query<RowDataPacket[]>('SELECT prefs FROM mbs_users WHERE id=1 FOR UPDATE');
    const before = readJson(users[0]?.prefs) ?? {};
    const after = change(before);
    const encoded = JSON.stringify(after);
    const depth = (v: unknown, n = 0): boolean =>
      n <= 6 && (!v || typeof v !== 'object' || Object.values(v).every((child) => depth(child, n + 1)));
    if (Buffer.byteLength(encoded) > 8192 || !depth(after))
      throw new RequestError(400, 'Invalid preference size or nesting');
    const checklist = after.checklist;
    if (
      checklist != null &&
      (!object(checklist) ||
        (checklist.hidden != null && typeof checklist.hidden !== 'boolean') ||
        (checklist.done != null &&
          (!Array.isArray(checklist.done) || !checklist.done.every((s) => steps.includes(s)))))
    )
      throw new RequestError(400, 'Invalid checklist');
    if (users.length) await conn.execute('UPDATE mbs_users SET prefs=? WHERE id=1', [encoded]);
    else
      await conn.execute(
        "INSERT INTO mbs_users (id,username,password_hash,role,is_active,allowed_connections,created_at,prefs) VALUES (1,'MBS','disabled','user',1,'*',?,?)",
        [Date.now() / 1000, encoded],
      );
    await conn.commit();
    return after;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}
export async function collections(includeArchived = false, reader: Pick<Pool, 'query'> = pool('NOTES')) {
  const [[all], [grants]] = await Promise.all([
    reader.query<RowDataPacket[]>('SELECT * FROM mbs_collections'),
    reader.query<RowDataPacket[]>('SELECT collection_id,user_id,role,level FROM mbs_permissions'),
  ]);
  const byId = new Map(all.map((c) => [c.id, c]));
  const visible = new Map<
    number,
    {
      row: RowDataPacket;
      access: string;
      shared: boolean;
      hidden: boolean;
      manage: boolean;
      ancestors: number[];
    }
  >();
  for (const col of all) {
    const chain: RowDataPacket[] = [],
      seen = new Set<number>();
    let cur = col;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      chain.push(cur);
      cur = byId.get(cur.parent_id);
    }
    const hidden = chain.some((c) => c.archived);
    if (!includeArchived && hidden) continue;
    const personal = chain.find((c) => c.personal_owner_id != null);
    const inherited = grants.filter((g) => seen.has(g.collection_id));
    const applicable = inherited.filter((g) => g.user_id === 1 || ['all', 'user'].includes(g.role));
    const edit = chain.some((c) => c.owner_id === 1) || applicable.some((g) => g.level === 'edit');
    const access = personal
      ? personal.personal_owner_id === 1
        ? 'edit'
        : null
      : edit
        ? 'edit'
        : applicable.length
          ? 'view'
          : null;
    if (access)
      visible.set(col.id, {
        row: col,
        hidden,
        access,
        shared: inherited.length > 0,
        manage: personal
          ? personal.personal_owner_id === 1 && col.personal_owner_id == null
          : chain.some((c) => c.owner_id === 1),
        ancestors: chain.map((c) => c.id),
      });
  }
  return visible;
}
async function catalog(
  kind: Kind,
  visible: Awaited<ReturnType<typeof collections>>,
  params: Record<string, unknown> = {},
  itemId?: number,
) {
  const ids = [...visible.keys()];
  if (params.collection != null && !visible.has(Number(params.collection)))
    throw new RequestError(404, 'Collection not found');
  if (!ids.length) return [];
  const isQuestion = kind === 'question';
  const columns = isQuestion ? 'i.kind,i.connection,i.model,' : '';
  const filter = ['i.collection_id IN (?)'],
    args: unknown[] = [kind, kind, ids];
  if (itemId === undefined) filter.push('i.archived=0');
  else {
    filter.push('i.id=?');
    args.push(itemId);
  }
  if (params.collection != null) {
    filter.push('i.collection_id=?');
    args.push(Number(params.collection));
  }
  if (params.models === 'true' && isQuestion) filter.push('i.model=1');
  if (params.favorites === 'true') filter.push('f.item_id IS NOT NULL');
  if (params.q) {
    filter.push("(i.name LIKE ? OR COALESCE(i.description,'') LIKE ?)");
    args.push('%' + params.q + '%', '%' + params.q + '%');
  }
  const limit = params.limit == null ? null : Number(params.limit);
  if (limit != null && (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000))
    throw new RequestError(422, 'Invalid limit');
  const records = await rows(
    `SELECT i.id,i.name,i.description,i.collection_id,i.owner_id,i.archived,i.created_at,i.updated_at,i.updated_by,i.import_key,
    i.verified_by,i.verified_at,${columns} u.username AS owner,f.created_at AS favorited_at,v.viewed_at
    FROM ${isQuestion ? 'mbs_questions' : 'mbs_dashboards'} i LEFT JOIN mbs_users u ON u.id=i.owner_id
    LEFT JOIN mbs_favorites f ON f.item_id=i.id AND f.user_id=1 AND f.item_type=?
    LEFT JOIN mbs_item_views v ON v.item_id=i.id AND v.user_id=1 AND v.item_type=?
    WHERE ${filter.join(' AND ')} ORDER BY ${!isQuestion || params.q || params.collection ? 'i.verified_by IS NULL,' : ''}i.updated_at DESC` +
      (limit ? ' LIMIT ?' : ''),
    limit ? [...args, limit] : args,
  );
  return records.map((r) => {
    const col = visible.get(r.collection_id)!;
    return {
      type: kind,
      id: r.id,
      name: r.name,
      description: r.description,
      collection_id: r.collection_id,
      collection: { id: r.collection_id, name: col.row.name, mine: col.row.personal_owner_id === 1 },
      access: col.access,
      owner: r.owner,
      owned: r.owner_id === 1,
      archived: Boolean(r.archived),
      favorite: r.favorited_at != null,
      favorited_at: r.favorited_at,
      viewed_at: r.viewed_at,
      verified: r.verified_by ? { by: r.verified_by, at: r.verified_at } : null,
      imported: r.import_key != null,
      updated_by: r.updated_by,
      created_at: r.created_at,
      updated_at: r.updated_at,
      ...(isQuestion ? { model: !!r.model, kind: r.kind, connection: r.connection } : {}),
    };
  });
}
export async function listItems(kind: Kind, params: Record<string, unknown>) {
  return catalog(kind, await collections(), { ...params, limit: params.limit ?? 200 });
}
export async function home() {
  const visible = await collections();
  const [dashboards, questions, settings, stored, flags] = await Promise.all([
    catalog('dashboard', visible),
    catalog('question', visible),
    rows("SELECT value FROM mbs_app_settings WHERE `key`='start_here_collection'"),
    prefs(),
    rows(`SELECT EXISTS(SELECT 1 FROM mbs_item_views WHERE user_id=1 AND item_type='dashboard') AS open_dashboard,
      EXISTS(SELECT 1 FROM mbs_questions WHERE owner_id=1) AS save_question,
      EXISTS(SELECT 1 FROM mbs_audit_log WHERE username='MBS' AND action IN ('search','browse')) AS find_record,
      EXISTS(SELECT 1 FROM mbs_audit_log WHERE username='MBS' AND action IN ('query','sql','federated')
      AND (CASE WHEN JSON_VALID(options) THEN COALESCE(JSON_EXTRACT(options,'$.question_id'),JSON_EXTRACT(options,'$.dashboard_id'),JSON_EXTRACT(options,'$.subscription_id')) END) IS NULL) AS ask_question`),
  ]);
  const items = [...dashboards, ...questions],
    recent = items
      .filter((i) => i.viewed_at != null)
      .sort((a, b) => b.viewed_at - a.viewed_at)
      .slice(0, 12);
  const ranked = dashboards
    .filter((d) => d.favorite || d.viewed_at != null || d.owned)
    .sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        (b.favorited_at ?? 0) - (a.favorited_at ?? 0) ||
        (b.viewed_at ?? 0) - (a.viewed_at ?? 0) ||
        b.updated_at - a.updated_at,
    )
    .slice(0, 6);
  const start = readJson(settings[0]?.value),
    entry = visible.get(start?.collection_id);
  let start_here = null;
  if (entry && (start.created_at == null || Math.abs(entry.row.created_at - start.created_at) < 0.000001)) {
    const c = entry.row,
      children = items
        .filter((i) => i.collection_id === c.id)
        .sort(
          (a, b) =>
            Number(!!b.verified) - Number(!!a.verified) ||
            Number(a.type === 'question') - Number(b.type === 'question') ||
            a.name.localeCompare(b.name),
        );
    start_here = {
      id: c.id,
      name: c.name,
      description: c.description,
      shared: entry.shared,
      items: children.slice(0, 24),
      total: children.length,
    };
  }
  let check = stored.checklist ?? {};
  if (!check.hidden && steps.some((s) => flags[0][s] && !check.done?.includes(s))) {
    const updated = await updatePrefs((current) => {
      const c = object(current.checklist) ? current.checklist : {};
      const done = Array.isArray(c.done) ? c.done : [];
      return { ...current, checklist: { ...c, done: steps.filter((s) => done.includes(s) || flags[0][s]) } };
    });
    check = updated.checklist;
  }
  return {
    recent,
    start_here,
    dashboards: ranked,
    checklist: { steps, done: check.done ?? [], hidden: check.hidden === true },
  };
}

function positive(raw: unknown) {
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) throw new RequestError(422, 'Invalid item id');
  return id;
}
type Visible = Awaited<ReturnType<typeof collections>>;
async function summary(kind: Kind, id: number, visible: Visible) {
  const [item] = await catalog(kind, visible, {}, id);
  if (!item) throw new RequestError(404, 'Item not found');
  const { owned, viewed_at, favorited_at, type, collection, ...shared } = item;
  return { ...shared, collection: { id: collection.id, name: collection.name } };
}
export function breadcrumbs(visible: Visible, collectionId: number) {
  const result: { id: number; name: string }[] = [],
    seen = new Set<number>();
  let col = visible.get(collectionId);
  while (col && !seen.has(col.row.id)) {
    seen.add(col.row.id);
    result.unshift({ id: col.row.id, name: col.row.name });
    col = visible.get(col.row.parent_id);
  }
  return result;
}
async function questionFields(id: number) {
  const [r] = await rows('SELECT spec,viz,parameters FROM mbs_questions WHERE id=?', [id]);
  if (!r) throw new RequestError(404, 'Question not found');
  return { spec: readJson(r.spec) ?? {}, viz: readJson(r.viz), parameters: readJson(r.parameters) ?? [] };
}
async function cardQuestion(id: number | null, visible: Visible) {
  if (id == null) return { state: 'deleted' };
  const [q] = await catalog('question', visible, {}, id);
  if (!q) return { state: 'hidden' };
  const { spec, viz, parameters } = await questionFields(id);
  const tables =
    q.kind === 'builder'
      ? [spec.source, ...(spec.joins ?? [])]
          .filter(Boolean)
          .map((s) => s.alias || s.table)
          .filter(Boolean)
      : [];
  return {
    state: q.archived ? 'archived' : 'ok',
    id: q.id,
    name: q.name,
    kind: q.kind,
    connection: q.connection,
    parameters,
    viz,
    tables,
    fields: q.kind === 'federated' ? (spec.result_columns ?? []).filter((c) => c?.name) : [],
    description: q.description,
    spec: q.kind === 'builder' ? spec : null,
  };
}
async function definition(kind: Kind, id: number, visible: Visible) {
  if (kind === 'question') return questionFields(id);
  const [r] = await rows('SELECT filters,tabs,settings FROM mbs_dashboards WHERE id=?', [id]);
  if (!r) throw new RequestError(404, 'Dashboard not found');
  const raw = await rows('SELECT * FROM mbs_dashboard_cards WHERE dashboard_id=? ORDER BY position', [id]);
  const questions = new Map<number, Awaited<ReturnType<typeof cardQuestion>>>();
  for (const qid of new Set<number>(
    raw.filter((c) => c.kind === 'question' && c.question_id !== null).map((c) => c.question_id),
  ))
    questions.set(qid, await cardQuestion(qid, visible));
  const cards = raw.map((c) => ({
    key: c.card_key,
    kind: c.kind,
    question_id: c.question_id,
    tab: c.tab,
    layout: readJson(c.layout) ?? {},
    viz: readJson(c.viz),
    title: c.title,
    text: c.text,
    mappings: readJson(c.mappings) ?? {},
    ...(c.kind === 'question'
      ? { question: c.question_id == null ? { state: 'deleted' } : questions.get(c.question_id) }
      : {}),
  }));
  return {
    filters: readJson(r.filters) ?? [],
    tabs: readJson(r.tabs) ?? [],
    settings: readJson(r.settings) ?? {},
    cards,
  };
}
export async function openItem(kind: Kind, raw: unknown) {
  const id = positive(raw),
    visible = await collections(true),
    item = await summary(kind, id, visible);
  const full = await definition(kind, id, visible);
  const db = pool('NOTES');
  try {
    await db.execute(
      'INSERT INTO mbs_item_views(user_id,item_type,item_id,viewed_at) VALUES (1,?,?,?) ON DUPLICATE KEY UPDATE viewed_at=VALUES(viewed_at)',
      [kind, id, Date.now() / 1000],
    );
    await db.query(
      'DELETE FROM mbs_item_views WHERE user_id=1 AND viewed_at < (SELECT oldest FROM (SELECT viewed_at AS oldest FROM mbs_item_views WHERE user_id=1 ORDER BY viewed_at DESC LIMIT 1 OFFSET 49) cutoff)',
    );
  } catch {
    console.warn('[MBS] Could not update recently viewed items');
  }
  return { ...item, path: breadcrumbs(visible, item.collection_id), ...full };
}
export async function favorite(kind: Kind, raw: unknown, on: boolean) {
  const id = positive(raw);
  await summary(kind, id, await collections(true));
  if (on)
    await pool('NOTES').execute(
      'INSERT INTO mbs_favorites(user_id,item_type,item_id,created_at) VALUES (1,?,?,?) ON DUPLICATE KEY UPDATE created_at=VALUES(created_at)',
      [kind, id, Date.now() / 1000],
    );
  else
    await pool('NOTES').execute('DELETE FROM mbs_favorites WHERE user_id=1 AND item_type=? AND item_id=?', [
      kind,
      id,
    ]);
  return { favorite: on };
}

export async function itemHistory(kind: Kind, raw: unknown, language: string, version?: number) {
  const id = positive(raw),
    visible = await collections(true);
  await summary(kind, id, visible);
  const fields = 'version,saved_by,saved_at,summary';
  if (version === undefined) {
    const versions = await rows(
      'SELECT ' + fields + ' FROM mbs_content_versions WHERE item_type=? AND item_id=? ORDER BY version DESC',
      [kind, id],
    );
    return {
      keep: 50,
      versions: versions.map((r) => ({
        ...r,
        summary: historySummary(r.summary, language),
        current: r.version === versions[0].version,
      })),
    };
  }
  const [record] = await rows(
    'SELECT ' +
      fields +
      ',data,(version=(SELECT MAX(version) FROM mbs_content_versions WHERE item_type=? AND item_id=?)) AS current FROM mbs_content_versions WHERE item_type=? AND item_id=? AND version=?',
    [kind, id, kind, id, version],
  );
  if (!record) throw new RequestError(404, 'Version not found');
  const data = JSON.parse(record.data);
  const result = {
    ...record,
    data,
    current: Boolean(record.current),
    summary: historySummary(record.summary, language),
  };
  if (kind === 'question') return result;
  const questions: Record<string, unknown> = {};
  for (const card of data.cards ?? []) {
    const qid = card.question_id;
    if (qid == null || Object.hasOwn(questions, qid)) continue;
    const [q] = await catalog('question', visible, {}, qid);
    questions[qid] = {
      state: q ? (q.archived ? 'archived' : 'ok') : 'hidden',
      id: q?.id ?? null,
      name: q?.name ?? null,
      kind: q?.kind ?? null,
    };
  }
  return { ...result, questions };
}

export async function personalId() {
  await pool('NOTES').execute(
    'INSERT INTO mbs_collections(name,owner_id,personal_owner_id,archived,created_at,updated_at) VALUES (?,1,1,0,?,?) ON DUPLICATE KEY UPDATE id=id',
    ["MBS's collection", Date.now() / 1000, Date.now() / 1000],
  );
  return Number(
    (
      await pool('NOTES').execute<RowDataPacket[]>('SELECT id FROM mbs_collections WHERE personal_owner_id=1')
    )[0][0].id,
  );
}

export async function createDashboard(body: Record<string, unknown>) {
  if (typeof body.name !== 'string' || !body.name.length || [...body.name].length > 200)
    throw new RequestError(422, 'Enter a name of up to 200 characters');
  const name = body.name.trim();
  if (!name) throw new RequestError(400, 'A name is required');
  if (
    body.description != null &&
    (typeof body.description !== 'string' || [...body.description].length > 5000)
  )
    throw new RequestError(422, 'Invalid description');
  const description = typeof body.description === 'string' ? body.description.trim() || null : null;
  const collectionId = body.collection_id == null ? await personalId() : positive(body.collection_id);
  const conn = await pool('NOTES').getConnection();
  let id: number;
  try {
    await conn.beginTransaction();
    const visible = await collections(true, conn);
    const collection = visible.get(collectionId);
    if (!collection) throw new RequestError(404, 'Collection not found');
    if (collection.access !== 'edit') throw new RequestError(403, 'Editing this collection is not allowed');
    if (collection.hidden) throw new RequestError(409, 'Restore the archived collection first');
    const now = Date.now() / 1000;
    const [insert] = await conn.execute<ResultSetHeader>(
      "INSERT INTO mbs_dashboards(name,description,collection_id,owner_id,archived,filters,tabs,settings,created_at,updated_at,updated_by) VALUES (?,?,?,1,0,'[]','[]','{}',?,?,'MBS')",
      [name, description, collectionId, now, now],
    );
    id = insert.insertId;
    const snapshot = { name, description, filters: [], tabs: [], cards: [], settings: {} };
    await conn.execute(
      "INSERT INTO mbs_content_versions(item_type,item_id,version,data,summary,saved_by,saved_at) VALUES ('dashboard',?,1,?,?,'MBS',?)",
      [id, JSON.stringify(snapshot), JSON.stringify([['created']]), now],
    );
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  const visible = await collections(true),
    item = await summary('dashboard', id, visible);
  return {
    ...item,
    path: breadcrumbs(visible, collectionId),
    ...(await definition('dashboard', id, visible)),
  };
}
