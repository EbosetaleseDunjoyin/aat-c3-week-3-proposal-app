import { defineConfig } from 'vitest/config';
// Calls the real Claude API and costs money, so `npm test` never picks it up.
export default defineConfig({ test: { globals: true, include: ['test/**/*.live.ts'], testTimeout: 300_000, maxConcurrency: 15 } });
