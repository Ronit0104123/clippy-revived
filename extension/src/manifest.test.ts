import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifestConfig from '../manifest.config';

// The permission list is a promise to the user. Changing it should be a deliberate act.
describe('manifest', () => {
  const build = manifestConfig as unknown as (env: { mode: string }) => {
    permissions: string[];
    host_permissions?: string[];
    side_panel?: { default_path: string };
    content_scripts: Array<{ js: string[]; matches: string[]; world?: string; run_at?: string }>;
    action: { default_popup: string };
  };
  const manifest = build({ mode: 'production' });

  it('asks for exactly these permissions', () => {
    expect([...manifest.permissions].sort()).toEqual([
      'activeTab',
      'scripting',
      'sidePanel',
      'storage',
    ]);
  });

  it('points the side panel at a page that exists, and it is the popup page with a side layout', () => {
    const path = manifest.side_panel?.default_path;
    expect(path).toBe('src/popup/side.html');
    const file = join(__dirname, '..', path!);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, 'utf8')).toContain('<body class="side">');
    expect(existsSync(join(__dirname, '..', manifest.action.default_popup))).toBe(true);
  });

  it('runs one tiny script in the page world, on LeetCode only, and nothing else there', () => {
    const inPage = manifest.content_scripts.filter((c) => c.world === 'MAIN');
    expect(inPage).toHaveLength(1);
    expect(inPage[0]?.js).toEqual(['src/content/page-code.iife.ts']);
    expect(inPage[0]?.run_at).toBe('document_start');
    expect(inPage[0]?.matches).toEqual(['https://leetcode.com/*']);
    expect(manifest.content_scripts.filter((c) => c.world !== 'MAIN')).toHaveLength(1);
  });

  it('asks for no host access of its own', () => {
    expect(manifest.host_permissions ?? []).toEqual([]);
  });

  it('carries no key unless EXTENSION_KEY is set, so the store zip uploads', () => {
    expect(process.env.EXTENSION_KEY).toBeUndefined();
    expect(manifest).not.toHaveProperty('key');
  });
});
