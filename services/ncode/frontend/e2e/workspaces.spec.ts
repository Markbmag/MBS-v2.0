import { test, expect } from '@playwright/test';

test('workspace login, Kanban, word search and retired SQL endpoint', async ({ page }) => {
  const password = process.env.MBS_TEST_WORKSPACE_PASSWORD;
  if (!password) throw Error('Set MBS_TEST_WORKSPACE_PASSWORD for the test instance');
  await page.goto('/kanban');
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  await expect(page.getByTestId('new-board')).toBeVisible();
  await page.goto('/search');
  await expect(page.getByTestId('search-example')).toBeVisible();
  await expect(page.locator('a[href="/sql"], a[href="/combine"], a[href="/xray"]')).toHaveCount(0);
  const removed = await page.request.post('/ncode-api/api/query/sql', { data: {} });
  expect(removed.status()).toBe(404);
});
