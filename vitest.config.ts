import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    // Several tests use isolated temp directories / in-memory SQLite; run files independently.
    fileParallelism: true,
  },
});
