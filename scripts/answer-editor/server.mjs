// Offline only. Supabase is replaced at module resolution, before any page code loads.
import { createServer } from 'vite';
import { resolve } from 'node:path';
const server = await createServer({
  configFile: false,
  envFile: false,
  resolve: {
    alias: [{
      find: /^@\/integrations\/supabase\/client$/,
      replacement: resolve('scripts/answer-editor/mock.ts'),
    }, { find: '@', replacement: resolve('src') }],
  },
  plugins: [{
    name: 'offline-only',
    enforce: 'pre',
    resolveId(id) {
      if (/integrations\/supabase\/client(?:\.ts)?$/.test(id)) {
        return resolve('scripts/answer-editor/mock.ts');
      }
    },
  }],
  esbuild: { jsx: 'automatic' },
  server: { host: '127.0.0.1', port: 5197, strictPort: true },
  optimizeDeps: { entries: ['scripts/answer-editor/index.html'], include: ['mathlive','react-dom'] },
});
await server.listen();
server.printUrls();
