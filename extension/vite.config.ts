/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.config';

export default defineConfig(({ mode }) => {
  // PROXY_URL comes from the repo-root .env (see .env.example). Default: local `wrangler dev`.
  const env = loadEnv(mode, '..', '');
  const proxyUrl = env.PROXY_URL || 'http://localhost:8787';
  // A store build must point at a deployed HTTPS proxy, never at localhost.
  if (process.env.CLIPPY_RELEASE === '1') {
    if (mode !== 'production') throw new Error('Release builds must use --mode production.');
    if (!/^https:\/\//.test(proxyUrl))
      throw new Error(
        `Release build needs an https PROXY_URL (got "${proxyUrl}"). See docs/RELEASE.md.`,
      );
  }
  return {
    define: {
      __PROXY_URL__: JSON.stringify(proxyUrl),
      __DEV_SITES__: JSON.stringify(mode !== 'production'),
    },
    plugins: [crx({ manifest })],
    // Preloading would add <link> tags to the page Clippy runs on.
    // The notes page isn't named in the manifest, so it is listed here to be built too.
    build: {
      sourcemap: false,
      modulePreload: false,
      rollupOptions: { input: { notes: 'src/notes/index.html' } },
    },
    test: { environment: 'node', include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] },
  };
});
