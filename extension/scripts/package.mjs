/* global console, process, URL */
// Packs dist/ into a Chrome Web Store zip after checking the build is release-safe.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const manifest = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
const fail = (msg) => {
  console.error(`release check failed: ${msg}`);
  process.exit(1);
};

const matches = manifest.content_scripts.flatMap((c) => c.matches);
if (matches.some((m) => /localhost|127\.0\.0\.1/.test(m))) fail('localhost in content_scripts');
if (manifest.host_permissions?.length) fail('unexpected host_permissions');
const perms = [...manifest.permissions].sort().join(',');
if (perms !== 'activeTab,scripting,sidePanel,storage') fail(`unexpected permissions: ${perms}`);
const panel = manifest.side_panel?.default_path;
if (!panel || !existsSync(join(dist, panel))) fail(`side panel page missing: ${panel}`);
if (!manifest.icons?.['128']) fail('missing 128px icon');

// No source maps, no dev proxy URL baked into any bundle.
const files = [];
const walk = (d) =>
  readdirSync(d).forEach((f) => {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else files.push(p);
  });
walk(dist);
if (files.some((f) => f.endsWith('.map'))) fail('source maps in dist');
for (const f of files.filter((f) => f.endsWith('.js'))) {
  const js = readFileSync(f, 'utf8');
  if (js.includes('localhost:8787')) fail(`dev proxy URL in ${f}`);
  if (js.includes('__vite__mapDeps')) fail(`page preload code in ${f}`);
}

// A build with a key is for loading unpacked; the store refuses it, so name it apart.
const out = `clippy-revived-${manifest.version}${manifest.key ? '-unpacked' : ''}.zip`;
execFileSync('zip', ['-qr', join('..', out), '.'], { cwd: dist });
console.log(`packed ${out} (${files.length} files, v${manifest.version})`);
