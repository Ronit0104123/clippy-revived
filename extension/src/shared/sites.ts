// Where Clippy helps: LeetCode problems and YouTube videos.
// Local mock pages are added only in development builds, never in a release.
export const SITE_MATCHES = ['https://leetcode.com/problems/*', 'https://www.youtube.com/watch*'];
// Where the script is loaded (used by the manifest). Both sites switch pages without loading a
// new one, so the script must already be there when someone clicks from a list into a problem
// or a video. Everywhere else on these sites it stays silent.
export const LOAD_MATCHES = ['https://leetcode.com/*', 'https://www.youtube.com/*'];
export const DEV_MATCHES = ['http://localhost/*', 'http://127.0.0.1/*'];

export const contentMatches = (dev: boolean): string[] =>
  dev ? [...LOAD_MATCHES, ...DEV_MATCHES] : [...LOAD_MATCHES];

declare const __DEV_SITES__: boolean | undefined;
const DEV = typeof __DEV_SITES__ === 'boolean' ? __DEV_SITES__ : true;
const HELP_MATCHES = DEV ? [...SITE_MATCHES, ...DEV_MATCHES] : [...SITE_MATCHES];

/** Minimal Chrome match-pattern check: scheme://host/path* (host exact, path prefix/glob). */
export function matchesPattern(url: string, pattern: string): boolean {
  const m = /^(https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
  if (!m) return false;
  const [, scheme, host, path] = m;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== `${scheme}:` || u.hostname !== host) return false;
  const re = new RegExp(
    `^${(path ?? '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`,
  );
  return re.test(u.pathname + u.search);
}

/** A page Clippy helps on: a LeetCode problem or a YouTube video. */
export const isBuiltInSite = (url: string) => HELP_MATCHES.some((p) => matchesPattern(url, p));
