// Tiny DOM builder shared by the popup and the on-page card.
// Text goes in via textContent only — never innerHTML (see .kiro/steering/security.md).

type Props = {
  class?: string;
  text?: string;
  attrs?: Record<string, string>;
  on?: Partial<Record<keyof HTMLElementEventMap, (e: Event) => void>>;
};

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  children: Array<Node | null | false> = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) node.setAttribute(k, v);
  for (const [k, fn] of Object.entries(props.on ?? {})) if (fn) node.addEventListener(k, fn);
  for (const c of children) if (c) node.append(c);
  return node;
}

/** Attach CSS to a shadow root or document, with a fallback where constructable sheets are missing. */
export function adoptCss(target: ShadowRoot | Document, css: string): void {
  const canAdopt =
    'adoptedStyleSheets' in target &&
    typeof CSSStyleSheet !== 'undefined' &&
    typeof CSSStyleSheet.prototype.replaceSync === 'function';
  if (canAdopt) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    target.adoptedStyleSheets = [...target.adoptedStyleSheets, sheet];
  } else {
    const style = document.createElement('style');
    style.textContent = css;
    (target instanceof Document ? target.head : target).append(style);
  }
}
