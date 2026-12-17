import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const separate = ['platform', 'shop', 'staff'].includes(mode);
  const target = process.env.SWIFTCART_API_TARGET || 'http://127.0.0.1:3000';
  // Each browser calls /api on its own origin. Only the development or preview
  // server needs the backend address. Production hosts provide the same proxy.
  const proxy = {
    '/api': target,
    '/docs': target,
    '/openapi.yaml': target,
  };
  const port = mode === 'staff' ? 5174 : 5173;
  return {
    root: mode === 'platform' ? 'web/platform' : mode === 'staff' ? 'web/staff' : 'web',
    publicDir: resolve('web/public'),
    cacheDir: resolve('node_modules/.vite', separate ? mode : 'combined'),
    build: { outDir: resolve(separate ? 'dist-' + mode : 'dist'), emptyOutDir: true },
    server: { port, proxy },
    preview: { port, proxy },
  };
});
