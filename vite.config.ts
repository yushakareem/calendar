import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/calendar/',
  build: { outDir: 'dist' },
  // Other git worktrees under .claude/ must not reload this one's page.
  server: { watch: { ignored: ['**/.claude/**'] } },
  test: {
    // Every test lives in tests/, so it can cover files outside src/ (such as the
    // Apps Script) without picking up other git worktrees under .claude/.
    include: ['tests/**/*.test.ts'],
  },
});
