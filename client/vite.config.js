import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const root = path.dirname(fileURLToPath(import.meta.url));
const ncodeDist = path.resolve(root, '../services/ncode/frontend/dist');

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function ncodeStatic() {
  return {
    name: 'mbs-search-static',
    configureServer(server) {
      server.middlewares.use('/ncode', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        let pathname;
        try { pathname = decodeURIComponent((req.url || '/').split('?')[0]); }
        catch (_) { res.statusCode = 400; return res.end('Bad path'); }
        if (pathname === '/' ) { res.statusCode = 302; res.setHeader('Location', '/search-engine'); return res.end(); }
        if (pathname === '/start' || pathname === '/start/') { res.statusCode = 302; res.setHeader('Location', '/services'); return res.end(); }
        if (pathname === '/kanban' || pathname.startsWith('/kanban/')) { res.statusCode = 302; res.setHeader('Location', pathname); return res.end(); }
        if (pathname === '/search' || pathname.startsWith('/search/')) { res.statusCode = 302; res.setHeader('Location', '/search-engine'); return res.end(); }
        const file = pathname === '/' ? path.join(ncodeDist, 'index.html') : path.resolve(ncodeDist, `.${pathname}`);
        if (!file.startsWith(ncodeDist + path.sep)) {
          res.statusCode = 403;
          return res.end('Forbidden');
        }
        let target = file;
        if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
          if (pathname.startsWith('/assets/')) { res.statusCode = 404; return res.end('Not found'); }
          target = path.join(ncodeDist, 'index.html');
        }
        if (!fs.existsSync(target)) { res.statusCode = 503; return res.end('MBS Search frontend is not built'); }
        res.setHeader('Content-Type', mime[path.extname(target).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Cache-Control', target.includes(path.sep + 'assets' + path.sep) ? 'public, max-age=31536000, immutable' : 'no-cache');
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(target).pipe(res);
      });
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const pathname = (req.url || '/').split('?')[0];
        const legacy = pathname.match(/^\/ncode\/(start|kanban(?:\/.*)?|search(?:\/.*)?)$/);
        if (legacy) {
          res.statusCode = 302;
          res.setHeader('Location', legacy[1] === 'start' ? '/services' : legacy[1].startsWith('kanban') ? pathname.replace(/^\/ncode/, '') : '/search-engine');
          return res.end();
        }
        const appRoute = /^\/(?:kanban(?:\/.*)?|search-engine|search|browse|library(?:\/.*)?|questions(?:\/.*)?|sql|combine|datasets|xray|dashboards(?:\/.*)?|subscriptions|glossary|search-admin(?:\/.*)?)$/;
        if (!appRoute.test(pathname)) return next();
        const index = path.join(ncodeDist, 'index.html');
        if (!fs.existsSync(index)) { res.statusCode = 503; return res.end('MBS Search frontend is not built'); }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(index).pipe(res);
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), ncodeStatic()],
  server: {
    host: '0.0.0.0',
    port: 30000,
    strictPort: true,
    proxy: {
      '/ncode-api': {
        target: 'http://127.0.0.1:40000',
        changeOrigin: true,
        ws: true,
        xfwd: true,
        configure(proxy) {
          proxy.on('proxyReq', (proxyReq, req) => proxyReq.setHeader('x-forwarded-host', req.headers.host || 'localhost:30000'));
          proxy.on('proxyReqWs', (proxyReq, req) => proxyReq.setHeader('x-forwarded-host', req.headers.host || 'localhost:30000'));
        },
      },
      '/api': {
        target: 'http://127.0.0.1:40000',
        changeOrigin: true,
        xfwd: true,
      },
    },
  },
});
