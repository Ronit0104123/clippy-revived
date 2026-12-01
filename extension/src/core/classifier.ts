import type { PageType } from '../shared/messages';

/** Booleans the content script measures from the DOM; the classifier stays pure. */
export type DomProbes = {
  hasCodeEditor: boolean; // e.g. .monaco-editor, .CodeMirror, [role=textbox][data-mode-id]
  hasArticleBody: boolean; // <article>, main with long text
  hasVideo: boolean; // a visible <video>
};

const URL_RULES: ReadonlyArray<{
  host: string;
  path: RegExp;
  type: PageType;
  probe: keyof DomProbes;
}> = [
  { host: 'leetcode.com', path: /^\/problems\/[^/]+/, type: 'coding', probe: 'hasCodeEditor' },
  { host: 'www.youtube.com', path: /^\/watch$/, type: 'video', probe: 'hasVideo' },
];

/**
 * URL pattern confirmed by a DOM probe → that type. A known URL whose probe fails is
 * 'generic' (page changed / still loading). Unknown URLs fall back to DOM probes alone.
 */
export function classifyPage(url: string, probes: DomProbes): PageType {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'generic';
  }

  const rule = URL_RULES.find((r) => r.host === parsed.hostname && r.path.test(parsed.pathname));
  if (rule) return probes[rule.probe] ? rule.type : 'generic';

  if (probes.hasVideo) return 'video';
  if (probes.hasCodeEditor) return 'coding';
  if (probes.hasArticleBody) return 'article';
  return 'generic';
}
