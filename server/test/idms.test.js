'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readAllPages } = require('../src/services/idms/source');
const { claimValues } = require('../src/services/idms/store');

test('uses the IDMS page size and collects every unique claim', async () => {
  const calls = [];
  const claims = await readAllPages(async (page, size) => {
    calls.push([page, size]);
    return { pageSize: 1, totalElements: 2, content: [{ id: String(page) }] };
  });
  assert.deepEqual(calls, [[0, 2000], [1, 1]]);
  assert.deepEqual(claims, [{ id: '0' }, { id: '1' }]);
});

test('rejects incomplete or inconsistent snapshots before writing', async () => {
  const first = { totalElements: 2, pageSize: 1, content: [{ id: 'a' }] };
  for (const change of [{ content: [] }, { content: [{}] }, { content: [{ id: 'a' }] },
    { totalElements: 3 }, { pageSize: 2 }]) {
    const second = { ...first, content: [{ id: 'b' }], ...change };
    await assert.rejects(readAllPages(async index => index === 0 ? first : second));
  }
  for (const totalElements of [0, -1, 201, 'invalid']) {
    await assert.rejects(readAllPages(async () => ({ ...first, totalElements })));
  }
});

test('stores UTC timestamps and dates, IDMS approval codes and the original JSON', () => {
  for (const result of [null, 1, '2', 3, 6, 7, 9, 11]) {
    const claim = { id: 'a', createTime: '2026-12-01T01:00:00+03:00', processResult: result };
    const row = claimValues(claim);
    assert.deepEqual(row.slice(3, 5), ['2026-11-30 22:00:00', '2026-11-30']);
    assert.equal(row[8], [2, 6, 7, 9, 11].includes(Number(result)) ? 1 : 0);
    assert.deepEqual(JSON.parse(row.at(-1)), claim);
  }
  assert.equal(claimValues({ id: 'b' })[3], null);
  assert.throws(() => claimValues({ id: 'c', createTime: 'invalid' }));
});
