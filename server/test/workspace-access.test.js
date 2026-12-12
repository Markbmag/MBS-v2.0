const { test } = require('node:test');
const assert = require('node:assert/strict');

test('workspace passwords protect direct API requests and each browser owns its session', async () => {
  process.env.MBS_WORKSPACE_PASSWORD = 'test-fixture-only';
  const { app } = require('../src/app');
  require('../src/middleware/workspace-access');
  app.get('/api/idms/status', (_, res) => res.json({ ok: true }));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const root = 'http://127.0.0.1:' + server.address().port;
  const login = password => fetch(root + '/api/workspace/session', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password })
  });
  try {
    for (const path of ['/ncode-api/api/kanban/boards', '/api/idms/status', '/ncode-api/api/connections'])
      assert.equal((await fetch(root + path)).status, 401);
    assert.equal((await login('incorrect')).status, 403);
    const cookies = [];
    for (let i = 0; i < 2; i++) {
      const response = await login(process.env.MBS_WORKSPACE_PASSWORD);
      assert.equal(response.status, 204);
      const cookie = response.headers.get('set-cookie');
      assert.match(cookie, /HttpOnly/i);
      cookies.push(cookie.split(';')[0]);
    }
    assert.notEqual(cookies[0], cookies[1]);
    await fetch(root + '/api/workspace/session', { method:'DELETE', headers:{cookie:cookies[0]} });
    for (const [i, cookie] of cookies.entries()) {
      const response = await fetch(root + '/api/idms/status', { headers:{cookie} });
      assert.equal(response.status, i === 0 ? 401 : 200);
    }
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
