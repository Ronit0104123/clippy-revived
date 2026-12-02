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

export default defineManifest(({ mode }) => ({
  manifest_version: 3,
  name: 'Clippy, Revived',
  description:
    'Notices when you are stuck on a LeetCode problem or a YouTube video and shows a hint. Asks once per site before sending anything.',
  version: pkg.version,
  incognito: 'not_allowed',
  permissions: ['activeTab', 'storage', 'scripting'],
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
  content_scripts: [
    {
      // Release builds get LeetCode + YouTube only; dev builds add localhost mock pages.
      matches: contentMatches(mode !== 'production'),
      js: ['src/content/index.ts'],
      run_at: 'document_idle',
    },
  ],
}));
