import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.js'],
    // The long form tests (reserve a unit, record a payment) take 3-4 s alone and more when the whole suite runs in parallel.
    testTimeout: 20000,
    css: false,
  },
  server: {
    port: 5173,
  },
});
