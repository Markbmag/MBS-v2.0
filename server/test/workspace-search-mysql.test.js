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
    const valueUrl =
      '/api/connections/NOTES/values?table=' + table + '&column=title&q=' + encodeURIComponent('_10%');
    const choices = await (await api(valueUrl)).json();
    assert.equal(
      choices.values.reduce((sum, r) => sum + r.count, 0),
      2,
    );
    assert.equal((await (await api(valueUrl)).json()).cached, true);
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
    await t.test('published dashboard, saved question, favorite and recently viewed', async () => {
      const now = Date.now() / 1000;
      const [c] = await local.execute(
        'INSERT INTO mbs_collections(name,owner_id,archived,created_at,updated_at) VALUES (?,1,0,?,?)',
        [table, now, now],
      );
      let did, qid;
      try {
        const [q] = await local.execute(
          "INSERT INTO mbs_questions(name,collection_id,connection,kind,spec,parameters,owner_id,archived,model,created_at,updated_at) VALUES (?,?,'NOTES','builder',?,'[]',1,0,0,?,?)",
          [table, c.insertId, JSON.stringify({ source: { table } }), now, now],
        );
        qid = q.insertId;
        const creation = await api('/api/dashboards', {
          method: 'POST',
          body: JSON.stringify({ name: ' ' + table + ' ', collection_id: c.insertId }),
        });
        const created = await creation.json();
        assert.equal(creation.status, 200, JSON.stringify(created));
        did = created.id;
        assert.equal(created.name, table);
        assert.deepEqual(created.cards, []);
        await local.execute(
          "INSERT INTO mbs_dashboard_cards(dashboard_id,card_key,kind,question_id,layout,mappings,position) VALUES (?,'quality','question',?,'{}','{}',0)",
          [did, qid],
        );
        for (const [kind, id, content] of [
          ['question', qid, { source: { table } }],
          ['dashboard', did, { cards: [{ question_id: qid }] }],
        ]) {
          const path = '/api/' + kind + 's/' + id + '/versions';
          for (const [version, changes] of [
            [1, [['created']]],
            [
              2,
              [
                ['added', 22],
                ['changed', ['layout', 'tabs']],
              ],
            ],
          ]) {
            if (kind === 'dashboard' && version === 1) continue;
            await local.execute(
              'INSERT INTO mbs_content_versions(item_type,item_id,version,data,summary,saved_by,saved_at) VALUES (?,?,?,?,?,?,?)',
              [kind, id, version, JSON.stringify(content), JSON.stringify(changes), 'MBS', now],
            );
          }
          const history = await (
            await api(path, { headers: { 'Accept-Language': 'ru-RU, en;q=0.8' } })
          ).json();
          assert.deepEqual(
            history.versions.map((v) => [v.version, v.current, v.summary]),
            [
              [2, true, 'Добавили 22 карточки, изменили расположение карточек и вкладки'],
              [1, false, 'Создали'],
            ],
          );
          const old = await (await api(path + '/1')).json();
          assert.equal(old.current, false);
          assert.equal(old.summary, 'Created');
          if (kind === 'dashboard') {
            assert.deepEqual(old.data.cards, []);
            assert.equal(old.data.name, table);
            const latest = await (await api(path + '/2')).json();
            assert.equal(latest.questions[qid].state, 'ok');
          } else assert.deepEqual(old.data, content);
          assert.equal((await api(path + '/3')).status, 404);
        }
        const dash = await (await api('/api/dashboards/' + did)).json();
        assert.equal(dash.cards[0].question.name, table);
        assert.equal(dash.cards[0].question.state, 'ok');
        assert.equal(dash.path.at(-1).id, c.insertId);
        assert.deepEqual((await (await api('/api/questions/' + qid)).json()).spec, { source: { table } });
        assert.equal((await api('/api/dashboards/' + did + '/favorite', { method: 'PUT' })).status, 200);
        assert.ok((await (await api('/api/home')).json()).dashboards.some((d) => d.id === did && d.favorite));
        assert.equal((await api('/api/dashboards/' + did + '/favorite', { method: 'DELETE' })).status, 200);
      } finally {
        for (const [kind, id] of [
          ['question', qid],
          ['dashboard', did],
        ])
          if (id) {
            await local.execute('DELETE FROM mbs_content_versions WHERE item_type=? AND item_id=?', [
              kind,
              id,
            ]);
            await local.execute('DELETE FROM mbs_item_views WHERE user_id=1 AND item_type=? AND item_id=?', [
              kind,
              id,
            ]);
            await local.execute('DELETE FROM mbs_favorites WHERE user_id=1 AND item_type=? AND item_id=?', [
              kind,
              id,
            ]);
          }
        if (did) {
          await local.execute('DELETE FROM mbs_dashboard_cards WHERE dashboard_id=?', [did]);
          await local.execute('DELETE FROM mbs_dashboards WHERE id=?', [did]);
        }
        if (qid) await local.execute('DELETE FROM mbs_questions WHERE id=?', [qid]);
        await local.execute('DELETE FROM mbs_collections WHERE id=?', [c.insertId]);
      }
    });
    await t.test('CSV, Excel and Parquet round trip through NOTES', async () => {
      const { Workbook } = require('exceljs'),
        book = new Workbook(),
        sheet = book.addWorksheet('Details');
      sheet.addRow(['part', 'total']);
      sheet.addRow(['Крыло', 7]);
      const input = await book.xlsx.writeBuffer();
      const fs = require('node:fs/promises'),
        path = require('node:path');
      const ids = [];
      let parquet;
      try {
        for (const ext of ['csv', 'xlsx', 'parquet']) {
          const file =
            ext === 'csv' ? Buffer.from('part;total\nКрыло;12,5\n') : ext === 'xlsx' ? input : parquet;
          const response = await api('/api/datasets?filename=' + table + '.' + ext + '&delimiter=semicolon', {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: file,
          });
          const d = await response.json();
          assert.equal(response.status, 200, JSON.stringify(d));
          ids.push(d.id);
          assert.equal(d.row_count, 1);
          assert.equal(d.columns[1].type, 'number');
          if (ext === 'csv') {
            assert.equal(d.read_as.number_format, 'comma');
            const [[record]] = await local.execute('SELECT file FROM mbs_datasets WHERE id=?', [d.id]);
            parquet = await fs.readFile(path.join(__dirname, '../data/workspaces/datasets', record.file));
          }
          assert.ok(
            (await (await api('/api/datasets?q=' + table)).json()).datasets.some((row) => row.id === d.id),
          );
          assert.equal((await api('/api/datasets/' + d.id, { method: 'DELETE' })).status, 409);
        }
      } finally {
        for (const id of ids) {
          assert.equal(
            (await api('/api/datasets/' + id, { method: 'PATCH', body: JSON.stringify({ archived: true }) }))
              .status,
            200,
          );
          assert.equal((await api('/api/datasets/' + id, { method: 'DELETE' })).status, 200);
        }
      }
    });
    assert.equal(fallback, 0, 'native routes must not load Python');
  },
);
