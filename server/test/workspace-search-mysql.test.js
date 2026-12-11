'use strict';
require('tsx/cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const mysql = require('mysql2/promise');
const { WebSocketServer, WebSocket } = require('ws');

// Connect only to an explicitly selected, disposable test schema.
test(
  'shared workspace login, search socket, matching modes, table detail and CSV on MySQL',
  {
    skip: !process.env.MBS_TEST_MYSQL_DATABASE,
  },
  async (t) => {
    const local = mysql.createPool({
      host: '127.0.0.1',
      port: Number(process.env.MBS_TEST_MYSQL_PORT || 3306),
      database: process.env.MBS_TEST_MYSQL_DATABASE,
      user: process.env.MBS_TEST_MYSQL_USER || 'root',
      password: process.env.MBS_TEST_MYSQL_PASSWORD || '',
      dateStrings: true,
    });
    const table = 'search_test_' + randomUUID().replaceAll('-', '');
    process.env.NOTES_HOST = '127.0.0.1';
    process.env.NOTES_NAME = process.env.MBS_TEST_MYSQL_DATABASE;
    process.env.MBS_WORKSPACE_PASSWORD = randomUUID();
    const dbPath = require.resolve('../src/db');
    require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: { notesPool: local } };
    const bridge = require('../src/services/ncode-bridge');
    let fallback = 0;
    bridge.httpMiddleware = (_req, res) => {
      fallback++;
      res.sendStatus(501);
    };
    const { app } = require('../src/app');
    const { authorized } = require('../src/middleware/workspace-access');
    const { searchSocket } = require('../src/routes/workspace-search.cts');
    const server = http.createServer(app);
    const sockets = new WebSocketServer({ noServer: true });
    server.on('upgrade', (req, socket, head) => {
      if (!authorized(req)) return socket.destroy();
      sockets.handleUpgrade(req, socket, head, (ws) => searchSocket(req.url.split('/').pop(), ws));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = 'http://127.0.0.1:' + server.address().port;
    const phrases = [];
    t.after(async () => {
      sockets.close();
      await new Promise((resolve) => server.close(resolve));
      await local.query('DROP TABLE IF EXISTS ??', [table]);
      await local.query('DELETE FROM mbs_audit_log WHERE username=? AND (phrase IN (?) OR phrase LIKE ?)', [
        'MBS',
        phrases.length ? phrases : [''],
        table + '%',
      ]);
      await local.end();
    });
    await local.query('CREATE TABLE ?? (id BIGINT PRIMARY KEY, title VARCHAR(180), raw_data BLOB)', [table]);
    await local.query('INSERT INTO ?? VALUES (9007199254740993,?,NULL),(2,?,NULL)', [
      table,
      'Деталь_10%',
      'деталь_10%',
    ]);
    const auth = await fetch(origin + '/api/workspace/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: process.env.MBS_WORKSPACE_PASSWORD }),
    });
    assert.equal(auth.status, 204);
    const cookie = auth.headers.get('set-cookie').split(';')[0];
    const api = async (path, init = {}) =>
      fetch(origin + '/ncode-api' + path, {
        ...init,
        headers: { cookie, 'Content-Type': 'application/json', ...init.headers },
      });
    assert.equal((await fetch(origin + '/ncode-api/api/auth/me')).status, 401);
    assert.equal((await (await api('/api/auth/me')).json()).username, 'MBS');
    assert.equal((await api('/api/home')).status, 200);
    assert.equal((await api('/api/questions?limit=20')).status, 200);
    assert.equal((await api('/api/dashboards?limit=20')).status, 200);
    assert.ok(
      (await (await api('/api/connections/NOTES/tables')).json()).tables.some((t) => t.name === table),
    );
    const columns = (await (await api('/api/connections/NOTES/schema')).json()).tables.find(
      (t) => t.name === table,
    ).columns;
    assert.ok(columns.some((c) => c.name === 'title' && c.type === 'string'));
    async function search(opts) {
      phrases.push(opts.phrase);
      const response = await api('/api/search', {
        method: 'POST',
        body: JSON.stringify({ connection: 'NOTES', tables: [table], ...opts }),
      });
      assert.equal(response.status, 202);
      const { task_id } = await response.json();
      const ws = new WebSocket(origin.replace('http', 'ws') + '/ncode-api/ws/' + task_id, {
        headers: { cookie },
      });
      return new Promise((resolve, reject) => {
        ws.once('error', reject);
        ws.once('open', () => ws.send(JSON.stringify({ token: '', lang: 'ru' })));
        ws.on('message', (raw) => {
          const m = JSON.parse(raw);
          if (['completed', 'cancelled', 'error'].includes(m.status)) resolve(m);
        });
        ws.once('close', () => reject(Error('Socket closed before result')));
      });
    }
    const exact = await search({ phrase: 'Деталь_10%', match_mode: 'exact', case_sensitive: true });
    assert.equal(exact.status, 'completed', exact.message);
    assert.equal(exact.error_count, 0);
    assert.equal(exact.found, 1);
    assert.equal(exact.results[0].row.id, '9007199254740993');
    assert.deepEqual(exact.results[0].matched_columns, ['title']);
    const wildcard = await search({ phrase: '_10%', row_limit: 1 });
    assert.deepEqual(wildcard.truncated_tables, [table]);
    assert.equal((await search({ phrase: 'ДЕТ', match_mode: 'starts_with' })).found, 2);
    assert.equal((await search({ phrase: '9007199254740993', include_numeric: true })).found, 1);
    assert.equal((await search({ phrase: 'missing', exclude_tables: ['search_test_*'] })).total, 0);
    const endpoint = '/api/connections/NOTES/';
    const browse = await (await api(endpoint + 'browse?table=' + table + '&limit=1&sort=id')).json();
    assert.equal(browse.has_more, true);
    assert.deepEqual(browse.omitted, ['raw_data']);
    assert.ok((await (await api(endpoint + 'structure?table=' + table)).json()).columns[0].primary_key);
    assert.match(await (await api(endpoint + 'export?table=' + table)).text(), /9007199254740993;Деталь_10%/);
    assert.equal((await api(endpoint + 'structure?table=nonexistent')).status, 404);
    assert.equal(fallback, 0, 'native routes must not load Python');
  },
);
