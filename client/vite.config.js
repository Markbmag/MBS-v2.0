import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

const ncodeDist = path.resolve(__dirname, '../services/ncode/frontend/dist');
const contentTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

function ncodeStatic() {
  return {
    name: 'mbs-ncode-static',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url || !(req.url === '/ncode' || req.url.startsWith('/ncode/'))) return next();
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        let pathname;
        try { pathname = decodeURIComponent(req.url.split('?')[0].replace(/^\/ncode/, '')); }
        catch { res.statusCode = 400; return res.end('Bad URL'); }
        const target = path.resolve(ncodeDist, pathname === '/' || !pathname ? './index.html' : `.${pathname}`);
        if (!target.startsWith(ncodeDist + path.sep) && target !== path.join(ncodeDist, 'index.html')) {
          res.statusCode = 403; return res.end('Forbidden');
        }
        let file = target;
        if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
          if (pathname.startsWith('/assets/') || pathname.startsWith('/icons/')) {
            res.statusCode = 404; return res.end('Not found');
          }
          file = path.join(ncodeDist, 'index.html');
        }
        if (!fs.existsSync(file)) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          return res.end('Ncode frontend has not been built. Start the client with npm run dev.');
        }
        res.statusCode = 200;
        res.setHeader('Content-Type', contentTypes[path.extname(file).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Cache-Control', file.includes(path.sep + 'assets' + path.sep) ? 'public, max-age=31536000, immutable' : 'no-cache');
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(file).pipe(res);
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
        changeOrigin: false,
        xfwd: true,
        ws: true,
      },
      '/api': {
        target: 'http://127.0.0.1:40000',
        changeOrigin: true,
        xfwd: true,
      },
    },
  },
});
