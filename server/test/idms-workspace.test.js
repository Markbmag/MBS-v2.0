'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextTime } = require('../src/services/idms/schedule');
const { extract } = require('../src/services/idms/attachments');

test('monthly schedule clamps to the final UTC day of a short month', () => {
  const now = Date.parse('2028-01-31T22:30:00Z');
  assert.equal(nextTime(1, 'months', now), Date.parse('2028-02-29T22:30:00Z'));
  assert.equal(nextTime(2, 'weeks', now), Date.parse('2028-02-14T22:30:00Z'));
});

test('read unique original files on the claim and retain their kinds', () => {
  const doc = { fileId: 'doc-id', fileName: 'claim.xlsx' };
  const detail = {
    claimDetails: [doc, doc],
    damagedFile: [{ fileID: 'picture-id', name: 'damage.jpg' }],
    attachmentsApprove: [{ attachment: { fileId: 'review-id', fileName: 'review.pdf' } }],
    unrelated: { fileId: 'unused', name: 'unused' },
  };
  assert.deepEqual(extract(detail), [
    { id: 'doc-id', name: 'claim.xlsx', kind: 'excel' },
    { id: 'picture-id', name: 'damage.jpg', kind: 'picture' },
    { id: 'review-id', name: 'review.pdf', kind: 'review' },
  ]);
});
