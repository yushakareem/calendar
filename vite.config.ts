import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/calendar/',
  build: { outDir: 'dist' },
  test: {
    // Every test lives in tests/, so it can cover files outside src/ (such as the
    // Apps Script) without picking up other git worktrees under .claude/.
    include: ['tests/**/*.test.ts'],
  },
});
