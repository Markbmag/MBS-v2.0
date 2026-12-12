'use strict';

/**
 * Node-side Kanban infrastructure for MBS.
 *
 * IMPORTANT:
 * - Uses the existing NOTES connection (the same physical MBS database).
 * - Never creates a database, table, or column.
 * - Uses the existing mbs_kanban_* schema and shared MBS identity.
 * - File storage stays under server/data/workspaces/kanban, matching the
 *   embedded MBS workspace layout.
 */

const path = require('node:path');
const { EventEmitter } = require('node:events');

const USER = Object.freeze({ id: 1, username: 'MBS', is_admin: false, group_ids: [] });

const REQUIRED_COLUMNS = Object.freeze({
  mbs_kanban_boards: [
    'id', 'name', 'description', 'color', 'owner_id', 'archived',
    'created_at', 'updated_at', 'updated_by', 'private', 'done_keep_days',
  ],
  mbs_kanban_board_members: ['id', 'board_id', 'user_id', 'group_id', 'role'],
  mbs_kanban_columns: ['id', 'board_id', 'name', 'color', 'position', 'is_done'],
  mbs_kanban_labels: ['id', 'board_id', 'name', 'color'],
  mbs_kanban_cards: [
    'id', 'board_id', 'column_id', 'title', 'description', 'priority',
    'start_date', 'due_date', 'position', 'archived', 'completed_at',
    'repeat_rule', 'created_by', 'created_at', 'updated_at', 'updated_by',
  ],
  mbs_kanban_card_assignees: ['card_id', 'user_id'],
  mbs_kanban_card_labels: ['card_id', 'label_id'],
  mbs_kanban_checklist_items: [
    'id', 'card_id', 'text', 'done', 'done_by', 'done_at', 'position', 'created_at',
  ],
  mbs_kanban_comments: ['id', 'card_id', 'user_id', 'body', 'created_at', 'edited_at'],
  mbs_kanban_attachments: [
    'id', 'card_id', 'filename', 'content_type', 'size', 'file', 'thumb', 'uploaded_by', 'created_at',
  ],
  mbs_kanban_activity: ['id', 'board_id', 'card_id', 'user_id', 'action', 'details', 'created_at'],
  mbs_kanban_card_links: ['id', 'card_id', 'kind', 'target_id', 'added_by', 'created_at'],
  mbs_kanban_card_names: ['card_id', 'name', 'position'],
});

const TABLES = Object.freeze(Object.keys(REQUIRED_COLUMNS));
const FILE_ROOT = path.resolve(__dirname, '../../../data/workspaces/kanban');
function getNotesPool() {
  return require('../../db').notesPool;
}

const events = new EventEmitter();
events.setMaxListeners(0);

let schemaCheck = null;

class KanbanError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'KanbanError';
    this.status = status;
  }
}

function positiveId(value: unknown, label = 'id'): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new KanbanError(400, `Invalid ${label}`);
  }
  return id;
}

function cleanNames(values: unknown): string[] {
  const result = [];
  const seen = new Set();
  for (const raw of Array.isArray(values) ? values : []) {
    const name = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const key = name.toLocaleLowerCase();
    if (name && !seen.has(key)) {
      seen.add(key);
      result.push(name);
    }
    if (result.length === 20) break;
  }
  return result;
}

function nextDue(rule: 'daily' | 'weekdays' | 'weekly' | 'monthly', dueValue: string | null, today = new Date()) {
  const parse = (value) => {
    if (!value) return new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    if (!match) throw new KanbanError(400, 'Invalid due_date');
    const parsed = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    if (parsed.toISOString().slice(0, 10) !== String(value)) throw new KanbanError(400, 'Invalid due_date');
    return parsed;
  };
  const date = parse(dueValue);
  const anchor = date.getUTCDate();
  const step = (value: Date) => {
    const next = new Date(value.getTime());
    if (rule === 'daily') next.setUTCDate(next.getUTCDate() + 1);
    else if (rule === 'weekdays') {
      do { next.setUTCDate(next.getUTCDate() + 1); } while (next.getUTCDay() === 0 || next.getUTCDay() === 6);
    } else if (rule === 'weekly') next.setUTCDate(next.getUTCDate() + 7);
    else if (rule === 'monthly') {
      const month = next.getUTCMonth() + 1;
      next.setUTCDate(1);
      next.setUTCMonth(month);
      const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
      next.setUTCDate(Math.min(anchor, last));
    } else throw new KanbanError(400, 'Invalid repeat rule');
    return next;
  };
  let result = step(date);
  const todayDate = parse(null);
  while (result <= todayDate) result = step(result);
  return result.toISOString().slice(0, 10);
}

async function assertSchema(force = false) {
  if (schemaCheck && !force) return schemaCheck;
  schemaCheck = (async () => {
    const pool = getNotesPool();
    const [tableRows] = await pool.query('SHOW TABLES');
    const available = new Set(tableRows.map((row) => String(Object.values(row)[0])));
    const missingTables = TABLES.filter((name) => !available.has(name));
    if (missingTables.length) {
      throw new Error('В NOTES отсутствуют таблицы Kanban: ' + missingTables.join(', '));
    }

    const missingColumns = [];
    for (const table of TABLES) {
      const [columns] = await pool.query(`SHOW COLUMNS FROM \`${table}\``);
      const actual = new Set(columns.map((column) => column.Field));
      for (const column of REQUIRED_COLUMNS[table]) {
        if (!actual.has(column)) missingColumns.push(`${table}.${column}`);
      }
    }
    if (missingColumns.length) {
      throw new Error('В таблицах NOTES отсутствуют колонки Kanban: ' + missingColumns.join(', '));
    }
    return { ok: true, tables: TABLES.length, database: 'NOTES' };
  })();
  try {
    return await schemaCheck;
  } catch (error) {
    schemaCheck = null;
    throw error;
  }
}

async function withTransaction<T>(work: (connection: import('mysql2/promise').PoolConnection) => Promise<T>): Promise<T> {
  const connection = await getNotesPool().getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try { await connection.rollback(); } catch (_) {}
    throw error;
  } finally {
    connection.release();
  }
}

function publishBoardChange(boardId: number, action: string, cardId: number | null = null, by = USER.username) {
  const event = {
    type: 'board_changed',
    board_id: Number(boardId),
    ...(cardId == null ? {} : { card_id: Number(cardId) }),
    by,
    action,
  };
  events.emit(`board:${Number(boardId)}`, event);
  return event;
}

module.exports = {
  USER,
  TABLES,
  REQUIRED_COLUMNS,
  FILE_ROOT,
  events,
  KanbanError,
  positiveId,
  cleanNames,
  nextDue,
  assertSchema,
  withTransaction,
  publishBoardChange,
};
