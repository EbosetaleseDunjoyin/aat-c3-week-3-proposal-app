import { runnerImport } from 'vite';
process.env.WEB_URL ??= 'http://localhost:3000';
await runnerImport(new URL('preview.ts', import.meta.url).pathname);
