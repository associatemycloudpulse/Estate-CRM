import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: { UPLOAD_DIR: path.join(os.tmpdir(), 'estate-crm-test-uploads') },
    include: ['tests/**/*.test.js'],
    globalSetup: ['tests/helpers/global-setup.js'],
    setupFiles: ['tests/helpers/setup.js'],
    testTimeout: 30000,
    hookTimeout: 60000,
    fileParallelism: false,
  },
});
