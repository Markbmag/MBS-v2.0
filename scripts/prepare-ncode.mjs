import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve('.mbs-build');
const patch = (relative, transform) => {
  const file = path.join(root, relative);
  if (!fs.existsSync(file)) throw new Error(`Ncode file missing: ${relative}`);
  const before = fs.readFileSync(file, 'utf8');
  const after = transform(before);
  if (after !== before) fs.writeFileSync(file, after, 'utf8');
};

patch('frontend/index.html', (s) => s
  .replace('href="/favicon.svg"', 'href="/ncode/favicon.svg"')
  .replace('href="/manifest.webmanifest"', 'href="/ncode/manifest.webmanifest"')
  .replaceAll('href="/icons/', 'href="/ncode/icons/'));
// MBS serves the embedded app on clean root routes (/kanban, /search-engine),
// so the embedded router must not add the legacy /ncode basename.
patch('frontend/src/main.tsx', (s) => s.replace('<BrowserRouter basename="/ncode">', '<BrowserRouter>'));
patch('frontend/src/api.ts', (s) => {
  const start = s.indexOf('export const WS_URL: string =');
  const end = s.indexOf('export const http', start);
  if (start < 0 || end < 0) throw new Error('Unexpected Ncode API URL implementation');
  const replacement = "export const WS_URL: string = window.location.origin.replace(/^http/, 'ws') + API_URL;";
  return s.slice(0, start) + replacement + '\n\n' + s.slice(end);
});
patch('frontend/src/pwa/register.ts', (s) => s.replace("register('/sw.js')", "register('/ncode/sw.js', { scope: '/ncode/' })"));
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
patch('frontend/src/shell/nav.ts', s => s.replace('BellIcon, ', '').replace('FolderIcon, ', '').replace('ShieldIcon, ', '').split('\n').filter(line => !/to: '\/(library|subscriptions|admin)'/.test(line)).join('\n'));
patch('frontend/src/routes.tsx', s => s.split('\n').filter(line => !/path="(library|subscriptions|admin)|const (LibraryPage|SubscriptionsPage) =/.test(line)).join('\n'));
for (const name of ['manifest', 'kanban']) patch('frontend/public/' + name + '.webmanifest', text => {
  const manifest = JSON.parse(text);
  manifest.name = manifest.name.replace('Ncode', 'MBS');
  manifest.short_name = manifest.short_name.replace('Ncode', 'MBS');
  for (const key of ['scope','id','start_url']) manifest[key] = '/ncode' + manifest[key];
  for (const icon of manifest.icons) icon.src = '/ncode' + icon.src;
  return JSON.stringify(manifest);
});
function brand(dir) {
  for (const entry of fs.readdirSync(dir,{withFileTypes:true})) {
    const file = path.join(dir,entry.name);
    if (entry.isDirectory()) brand(file);
    else if (/\.(tsx?|html)$/.test(entry.name)) fs.writeFileSync(file,fs.readFileSync(file,'utf8').replace(/\bNcode\b/g,'MBS'));
  }
}
brand(path.join(root,'frontend/src'));
patch('frontend/src/App.tsx', s => s.replace("await http.post('/api/auth/logout');", "await fetch('/api/workspace/session', {method:'DELETE'}); window.location.replace('/services');"));
patch('frontend/src/api.ts', s => s.replace('&& getToken()) {', ") { window.location.replace(window.location.pathname.startsWith('/ncode/kanban') ? '/kanban' : '/search-engine');"));
patch('frontend/index.html', s => s.replace(/\bNcode\b/g, 'MBS'));
