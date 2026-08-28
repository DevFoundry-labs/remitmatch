import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { defineConfig } from 'vitest/config';

const here = dirname(fileURLToPath(import.meta.url));
const dbPath = join(here, 'prisma', 'test.db').replace(/\\/g, '/');
const DATABASE_URL = `file:${dbPath}`;

// Ensure the main process (globalSetup runs here) shares the test database URL.
process.env.DATABASE_URL = DATABASE_URL;

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false, // single shared SQLite test DB; tests isolate by orgId
    testTimeout: 30000,
    hookTimeout: 30000,
    env: {
      DATABASE_URL,
      SESSION_SECRET: 'test-session-secret-at-least-32-characters-long-xxxx',
      NODE_ENV: 'test',
      CORS_ORIGIN: 'http://localhost:5173',
      COOKIE_SECURE: 'false',
    },
  },
});
