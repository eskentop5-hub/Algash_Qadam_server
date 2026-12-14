import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { resolve } from 'node:path';

// Две страницы: главная `/` (лёгкий скрипт без фреймворка) и рабочая часть `/app` (Preact).
// target es2018: работает на старых Android WebView (Chrome 66+).
export default defineConfig({
  plugins: [preact()],
  build: {
    target: 'es2018', sourcemap: false, chunkSizeWarningLimit: 120,
    rollupOptions: { input: { main: resolve(import.meta.dirname, 'index.html'), app: resolve(import.meta.dirname, 'app/index.html') } },
  },
  server: { proxy: { '/api': 'http://localhost:8787' } },
});
