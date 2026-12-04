import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };
import { contentMatches } from './src/shared/sites';

const ICONS = {
  16: 'icons/icon-16.png',
  32: 'icons/icon-32.png',
  48: 'icons/icon-48.png',
  128: 'icons/icon-128.png',
};

// Permissions are deliberately minimal — see README "Permissions justification"
// and .kiro/steering/security.md before changing anything here.

// The store item's public key (Developer Dashboard → Package → View public key). Set it only for
// the zip people load unpacked: it gives that copy the store ID, which the proxy allows. The store
// rejects uploads that carry a key, so the store zip is built without it.
const KEY = process.env.EXTENSION_KEY?.trim();

export default defineManifest(({ mode }) => ({
  manifest_version: 3,
  name: 'Clippy, Revived',
  ...(KEY ? { key: KEY } : {}),
  description:
    'Notices when you are stuck on a LeetCode problem or a YouTube video and shows a hint. Asks once per site before sending anything.',
  version: pkg.version,
  incognito: 'not_allowed',
  permissions: ['activeTab', 'storage', 'scripting', 'sidePanel'],
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'self'; base-uri 'none'",
  },
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  icons: ICONS,
  action: {
    default_popup: 'src/popup/index.html',
    default_title: 'Clippy, Revived',
    default_icon: ICONS,
  },
  // The panel the user can choose instead of the popup (Settings → Open Clippy as).
  side_panel: { default_path: 'src/popup/side.html' },
  content_scripts: [
    {
      // Lets the extension read the whole file from Monaco, which only draws the lines in view.
      // It runs in the page's world, answers a single event and sends nothing anywhere.
      matches: contentMatches(mode !== 'production').filter((m) => !m.includes('youtube.com')),
      js: ['src/content/page-code.iife.ts'],
      run_at: 'document_start',
      world: 'MAIN',
    },
    {
      // Release builds get LeetCode + YouTube only; dev builds add localhost mock pages.
      matches: contentMatches(mode !== 'production'),
      js: ['src/content/index.ts'],
      run_at: 'document_idle',
    },
  ],
}));
