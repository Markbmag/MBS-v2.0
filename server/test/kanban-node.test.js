'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const kanban = require('../src/services/kanban-node');
const boardStore = require('../src/services/kanban-node-store');
const cardStore = require('../src/services/kanban-node-cards');
const extras = require('../src/services/kanban-node-extras');
const attachments = require('../src/services/kanban-node-attachments');
const routes = require('../src/routes/ncode-kanban');
const websocket = require('../src/services/kanban-node-ws');

test('Kanban targets the existing NOTES schema only', () => {
  assert.equal(kanban.TABLES.length, 13);
  assert.equal(kanban.USER.id, 1);
  assert.equal(kanban.USER.username, 'MBS');
  assert.equal(kanban.USER.is_admin, false);
  assert.ok(kanban.TABLES.includes('mbs_kanban_cards'));
  assert.ok(kanban.REQUIRED_COLUMNS.mbs_kanban_cards.includes('repeat_rule'));
  assert.equal(path.relative(path.resolve(__dirname, '..'), kanban.FILE_ROOT), path.join('data', 'workspaces', 'kanban'));
});

test('positiveId rejects non-positive, fractional and unsafe identifiers', () => {
  assert.equal(kanban.positiveId('42'), 42);
  for (const value of [0, -1, 1.5, 'abc', Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => kanban.positiveId(value), { status: 400 });
  }
});

test('cleanNames trims, collapses whitespace, deduplicates case-insensitively and caps at 20', () => {
  assert.deepEqual(kanban.cleanNames(['  Ivan   Petrov ', 'ivan petrov', '', 'Anna']), ['Ivan Petrov', 'Anna']);
  assert.equal(kanban.cleanNames(Array.from({ length: 25 }, (_, i) => `Person ${i}`)).length, 20);
});

test('nextDue handles daily, weekdays, weekly and month-end recurrence', () => {
  assert.equal(kanban.nextDue('daily', '2026-12-10', new Date('2026-12-10T12:00:00Z')), '2026-12-11');
  assert.equal(kanban.nextDue('weekdays', '2026-12-11', new Date('2026-12-11T12:00:00Z')), '2026-12-14');
  assert.equal(kanban.nextDue('weekly', '2026-12-10', new Date('2026-12-10T12:00:00Z')), '2026-12-17');
  assert.equal(kanban.nextDue('monthly', '2026-01-31', new Date('2026-01-31T12:00:00Z')), '2026-02-28');
});

test('nextDue advances overdue recurring tasks until the next future date', () => {
  assert.equal(kanban.nextDue('daily', '2026-12-01', new Date('2026-12-10T12:00:00Z')), '2026-12-11');
});

test('Node Kanban modules load without starting Python or opening a database connection', () => {
  assert.equal(typeof boardStore.getBoard, 'function');
  assert.equal(typeof cardStore.moveCard, 'function');
  assert.equal(typeof extras.myCards, 'function');
  assert.equal(typeof attachments.uploadAttachment, 'function');
  assert.equal(typeof routes.handle, 'undefined');
  assert.equal(typeof websocket.handleKanbanWebSocket, 'function');
});
