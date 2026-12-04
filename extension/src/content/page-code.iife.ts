// Runs in the page's own JavaScript world, not the extension's. Monaco (LeetCode's editor) only
// draws the lines in view, but its model has the whole file, and only the page's world can reach
// it. When the extension asks, this copies the model's text into an attribute and does nothing
// else: it reads nothing but the editor, sends nothing anywhere, and the text is redacted and
// capped like everything else before it can leave the browser.

type MonacoEditor = { getDomNode?: () => Element | null; getModel?: () => ModelLike | null };
type ModelLike = { getValue?: () => string };
type MonacoGlobal = {
  editor?: { getEditors?: () => MonacoEditor[]; getModels?: () => ModelLike[] };
};

const ATTRIBUTE = 'data-clippy-code';
const MAX_CHARS = 200_000;

document.addEventListener('clippy:read-code', () => {
  const root = document.documentElement;
  try {
    const monaco = (window as unknown as { monaco?: MonacoGlobal }).monaco?.editor;
    const shown = document.querySelector('.monaco-editor');
    const editors = monaco?.getEditors?.() ?? [];
    // The editor the extension is reading, not some other Monaco box on the page.
    const mine =
      editors.find((e) => {
        const node = e.getDomNode?.();
        return (
          !!node && !!shown && (node === shown || node.contains(shown) || shown.contains(node))
        );
      }) ?? editors[0];
    const text = (mine?.getModel?.() ?? monaco?.getModels?.()[0])?.getValue?.();
    if (typeof text === 'string') root.setAttribute(ATTRIBUTE, text.slice(0, MAX_CHARS));
    else root.removeAttribute(ATTRIBUTE);
  } catch {
    root.removeAttribute(ATTRIBUTE);
  }
});

export {};
