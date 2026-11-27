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
    reportCompressedSize: false, // working out gzip sizes for the build report only slows the build
    // Grouping the styles keeps them in import order (Bootstrap first), the same order as a build without page splitting.
    // Libraries get their own files: they download side by side with the app, and stay cached when only the app changes.
    rolldownOptions: {
      experimental: { lazyBarrel: true }, // read only the icons actually imported, not all two thousand
      output: {
        codeSplitting: {
          groups: [
            { name: 'styles', test: /\.css$/ },
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 3 },
            { name: 'router', test: /node_modules[\\/](react-router|react-router-dom)[\\/]/, priority: 2 },
            { name: 'data', test: /node_modules[\\/]@tanstack[\\/]/, priority: 1 },
          ],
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
  // Development speed. Every package any screen imports is prepared when the server starts, so opening a new page never
  // stops to prepare one and reload the whole tab; and the source files are transformed ahead of the first visit.
  optimizeDeps: {
    entries: ['index.html', 'src/**/*.{js,jsx}', '!src/**/*.test.{js,jsx}', '!src/test/**'],
  },
  server: {
    port: 5173,
    warmup: {
      clientFiles: ['./src/main.jsx', './src/**/*.{js,jsx}', '!./src/**/*.test.{js,jsx}', '!./src/test/**'],
    },
  },
});
