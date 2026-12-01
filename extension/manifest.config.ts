import { defineManifest } from '@crxjs/vite-plugin';
import pkg from './package.json' with { type: 'json' };

// Permissions are deliberately minimal — see README "Permissions justification"
// and .kiro/steering/security.md before changing anything here.
export const CONTENT_MATCHES = [
  'https://leetcode.com/problems/*',
  'https://www.youtube.com/watch*',
  'http://localhost/*',
  'http://127.0.0.1/*',
];

export default defineManifest({
  manifest_version: 3,
  name: 'Clippy, Revived',
  description: 'Notices when you are stuck and asks — lightly — if you want help.',
  version: pkg.version,
  incognito: 'not_allowed',
  permissions: ['activeTab', 'storage', 'scripting'],
  // Per-origin opt-in from the popup (Task 6/8). Nothing is granted at install.
  optional_host_permissions: ['https://*/*', 'http://*/*'],
  content_security_policy: {
    extension_pages: "script-src 'self'; object-src 'self'; base-uri 'none'",
  },
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  action: { default_popup: 'src/popup/index.html', default_title: 'Clippy, Revived' },
  content_scripts: [
    { matches: CONTENT_MATCHES, js: ['src/content/index.ts'], run_at: 'document_idle' },
  ],
});
