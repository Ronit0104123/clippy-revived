/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.config';

export default defineConfig(({ mode }) => {
  // PROXY_URL comes from the repo-root .env (see .env.example). Default: local `wrangler dev`.
  const env = loadEnv(mode, '..', '');
  const proxyUrl = env.PROXY_URL || 'http://localhost:8787';
  return {
    define: { __PROXY_URL__: JSON.stringify(proxyUrl) },
    plugins: [crx({ manifest })],
    build: { sourcemap: false },
    test: { environment: 'node', include: ['src/**/*.test.ts', 'tests/**/*.test.ts'] },
  };
});
