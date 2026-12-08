import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 30000, // ваш порт
    proxy: {
      '/ncode-api': {
        target: 'http://127.0.0.1:4082',
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\\/ncode-api/, ''),
      },
      '/ncode': {
        target: 'http://127.0.0.1:5174',
        changeOrigin: true,
        ws: true,
      },
      '/api': {
        target: 'http://localhost:40000',
        changeOrigin: true,
        xfwd: true, // передаёт адрес компьютера серверу (для ограничения попыток ввода пароля)
      },
    },
  },
});