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
  build: {
    // Pages are split into separate scripts, but styles stay in one file: split stylesheets load in a different order, which
    // changes which rule wins, and some pages use classes from another page's stylesheet.
    cssCodeSplit: false,
    // Grouping the styles keeps them in import order (Bootstrap first), the same order as a build without page splitting.
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'styles', test: /\.css$/ }],
        },
      },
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
