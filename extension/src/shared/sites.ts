// Where Clippy runs (also used by the manifest): LeetCode problems and YouTube videos.
// Local mock pages are added only in development builds, never in a release.
export const SITE_MATCHES = ['https://leetcode.com/problems/*', 'https://www.youtube.com/watch*'];
export const DEV_MATCHES = ['http://localhost/*', 'http://127.0.0.1/*'];

export const contentMatches = (dev: boolean): string[] =>
  dev ? [...SITE_MATCHES, ...DEV_MATCHES] : [...SITE_MATCHES];

declare const __DEV_SITES__: boolean | undefined;
export const CONTENT_MATCHES = contentMatches(
  typeof __DEV_SITES__ === 'boolean' ? __DEV_SITES__ : true,
);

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

export const isBuiltInSite = (url: string) => CONTENT_MATCHES.some((p) => matchesPattern(url, p));
