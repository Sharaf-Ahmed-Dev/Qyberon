import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // Redirect all bullmq imports (including from ../workers) to our Vitest mock.
      bullmq: path.resolve(__dirname, 'tests/mocks/bullmq.ts'),
    },
  },
});
