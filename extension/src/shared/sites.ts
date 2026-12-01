// Where Clippy runs (also used by the manifest): LeetCode problems, YouTube videos,
// plus local mock pages for development.
export const CONTENT_MATCHES = [
  'https://leetcode.com/problems/*',
  'https://www.youtube.com/watch*',
  'http://localhost/*',
  'http://127.0.0.1/*',
];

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
