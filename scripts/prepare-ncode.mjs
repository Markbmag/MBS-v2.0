import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('services/ncode');
const patch = (relative, transform) => {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) throw new Error(`Ncode file missing: ${relative}. Run git submodule update --init --recursive.`);
  const before = fs.readFileSync(file, 'utf8');
  const after = transform(before);
  if (after !== before) fs.writeFileSync(file, after, 'utf8');
};

patch('frontend/index.html', (s) => s
  .replace('href="/favicon.svg"', 'href="/ncode/favicon.svg"')
  .replace('href="/manifest.webmanifest"', 'href="/ncode/manifest.webmanifest"')
  .replaceAll('href="/icons/', 'href="/ncode/icons/'));
patch('frontend/src/main.tsx', (s) => s.includes('basename="/ncode"') ? s : s.replace('<BrowserRouter>', '<BrowserRouter basename="/ncode">'));
patch('frontend/src/api.ts', (s) => {
  const start = s.indexOf('export const WS_URL: string =');
  const end = s.indexOf('export const http', start);
  if (start < 0 || end < 0) throw new Error('Unexpected Ncode API URL implementation');
  const replacement = `export const WS_URL: string = typeof window !== 'undefined'
  ? \`${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}${API_URL.startsWith('/') ? API_URL : API_URL.replace(/^http/, 'ws')}\`
  : '';`;
  return s.slice(0, start) + replacement + '\n\n' + s.slice(end);
});
patch('frontend/src/pwa/register.ts', (s) => s.replace("register('/sw.js')", "register('/ncode/sw.js', { scope: '/ncode/' })"));
patch('frontend/public/manifest.webmanifest', (s) => {
  const manifest = JSON.parse(s);
  manifest.id = '/ncode/';
  manifest.start_url = '/ncode/';
  manifest.scope = '/ncode/';
  manifest.icons = (manifest.icons || []).map((icon) => ({ ...icon, src: icon.src.startsWith('/ncode/') ? icon.src : `/ncode${icon.src}` }));
  return JSON.stringify(manifest, null, 2) + '\\n';
});
patch('frontend/public/kanban.webmanifest', (s) => {
  const manifest = JSON.parse(s);
  manifest.id = '/ncode/kanban';
  manifest.start_url = '/ncode/kanban';
  manifest.scope = '/ncode/';
  manifest.icons = (manifest.icons || []).map((icon) => ({ ...icon, src: icon.src.startsWith('/ncode/') ? icon.src : `/ncode${icon.src}` }));
  return JSON.stringify(manifest, null, 2) + '\\n';
});
patch('frontend/src/pwa/identity.ts', (s) => s.replaceAll("'/manifest.webmanifest'", "'/ncode/manifest.webmanifest'").replaceAll("'/kanban.webmanifest'", "'/ncode/kanban.webmanifest'").replaceAll("'/icons/", "'/ncode/icons/"));
patch('frontend/public/sw.js', (s) => s
  .replaceAll("'/'", "'/ncode/'")
  .replaceAll("'/manifest.webmanifest'", "'/ncode/manifest.webmanifest'")
  .replaceAll("'/kanban.webmanifest'", "'/ncode/kanban.webmanifest'")
  .replaceAll("'/favicon.svg'", "'/ncode/favicon.svg'")
  .replaceAll("'/icons/", "'/ncode/icons/")
  .replace("url.pathname.startsWith('/api/')", "url.pathname.startsWith('/ncode-api/')")
  .replace("url.pathname.startsWith('/ws/')", "url.pathname.startsWith('/ncode-api/ws/')")
  .replace("url.pathname.startsWith('/assets/')", "url.pathname.startsWith('/ncode/assets/')")
  .replace("url.pathname.startsWith('/icons/')", "url.pathname.startsWith('/ncode/icons/')"));
console.log('Ncode prepared for /ncode with isolated API and PWA scope.');
