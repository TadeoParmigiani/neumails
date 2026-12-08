import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Los tests comparten una base real de Postgres: se ejecutan en serie.
    fileParallelism: false,
    env: { NODE_ENV: 'test' },
    setupFiles: ['./test/setup.ts'],
  },
});
