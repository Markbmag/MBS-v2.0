'use strict';

const { createDecipheriv } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');

const SITE = 'https://idms.global-dft.com';
const CLAIMS = '/sales/api/v1/kdClaims/forCurrentUser';
const PAGE_SIZE = 500;
const ACCOUNT_FILES = ['business number.txt', 'user name.txt', 'password.txt'];

async function readAccount() {
  if (process.env.IDMS_ACCOUNT_KEY && !process.env.IDMS_ACCOUNT_DIR) {
    const data = await fs.readFile(path.join(__dirname, '../../../config/idms/account.enc'));
    try {
      const decipher = createDecipheriv('aes-256-gcm', Buffer.from(process.env.IDMS_ACCOUNT_KEY, 'base64'), data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(-16));
      const account = JSON.parse(Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString('utf8'));
      if (!Array.isArray(account) || account.length !== ACCOUNT_FILES.length ||
          !account.every(value => typeof value === 'string' && value.trim())) throw new Error();
      return account;
    } catch {
      throw new Error('Проверьте ключ IDMS_ACCOUNT_KEY в server/.env');
    }
  }
  const dir = path.resolve(__dirname, '../../..', process.env.IDMS_ACCOUNT_DIR || 'data/idms/account');
  return Promise.all(ACCOUNT_FILES.map(async file => {
    const value = await fs.readFile(path.join(dir, file), 'utf8').catch(() => '');
    if (!value.trim()) throw new Error(`Заполните файл IDMS «${file}» в ${dir}`);
    return value.trim();
  }));
}

async function signIn(page, account) {
  const response = await page.goto(SITE, { waitUntil: 'domcontentloaded' });
  if (response && !response.ok()) throw new Error(`Страница входа IDMS вернула HTTP ${response.status()}`);
  const form = page.locator('#enterpriseCode');
  await form.waitFor();
  if (new URL(page.url()).origin !== SITE) throw new Error('Неожиданный адрес формы входа IDMS');
  // Playwright may include the value passed to fill() in its error log.
  try {
    await form.fill(account[0]);
    await page.locator('#username').fill(account[1]);
    await page.locator('#password').fill(account[2]);
    await page.locator('#login, button:has-text("login")').first().click();
    await form.waitFor({ state: 'hidden' });
  } catch {
    throw new Error('Вход IDMS не завершён. Проверьте учётную запись и форму входа.');
  }
}

async function fetchPage(page, index, size, renew) {
  const url = SITE + CLAIMS + '?' + new URLSearchParams({ pageIndex: index, pageSize: size });
  for (let attempt = 1; attempt <= 3; attempt++) {
    const response = await page.evaluate(async url => {
      const result = await fetch(url, {
        credentials: 'same-origin', headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(45000),
      });
      const json = result.ok ? await result.json().catch(() => null) : null;
      return { status: result.status, payload: json?.payload };
    }, url).catch(() => null);
    if (Array.isArray(response?.payload?.content)) return response.payload;
    if (attempt === 3) {
      throw new Error(`Не удалось прочитать страницу ${index + 1} IDMS (HTTP ${response?.status ?? 'недоступен'})`);
    }
    if ([200, 401, 403].includes(response?.status)) await renew();
    await delay(1000 * attempt);
  }
}

async function readAllPages(readPage) {
  const first = await readPage(0, PAGE_SIZE);
  const total = Number(first.totalElements);
  const size = Number(first.pageSize ?? PAGE_SIZE);
  const pages = Math.ceil(total / size);
  if (!Number.isSafeInteger(total) || total < 1 || !Number.isSafeInteger(size) || size < 1 || pages > 200) {
    throw new Error('Некорректный размер или пустая выгрузка IDMS');
  }
  const seen = new Set();
  const claims = [];
  for (let index = 0; index < pages; index++) {
    const page = index === 0 ? first : await readPage(index, size);
    if (page.pageIndex != null && Number(page.pageIndex) !== index) throw new Error('IDMS вернул другую страницу');
    if (Number(page.pageSize ?? size) !== size || Number(page.totalElements) !== total) throw new Error('Параметры страниц IDMS изменились во время сбора');
    for (const claim of page.content) {
      if (!claim?.id || seen.has(claim.id)) throw new Error('Пустой или повторный ID заявки IDMS');
      seen.add(claim.id);
      claims.push(claim);
    }
  }
  if (claims.length !== total) throw new Error(`Неполная выгрузка IDMS: ${claims.length} из ${total}`);
  return claims;
}

async function withSession(work) {
  const account = await readAccount();
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ channel: process.env.IDMS_BROWSER_CHANNEL || undefined });
  try {
    const context = await browser.newContext({ locale: 'en-US' });
    context.setDefaultTimeout(45000);
    const page = await context.newPage();
    await signIn(page, account);
    return await work(page, async () => {
      await context.clearCookies();
      await signIn(page, account);
    });
  } finally {
    await browser.close();
  }
}

function fetchClaims() {
  return withSession((page, renew) => readAllPages((index, size) => fetchPage(page, index, size, renew)));
}

module.exports = { fetchClaims, readAllPages, withSession, SITE };
