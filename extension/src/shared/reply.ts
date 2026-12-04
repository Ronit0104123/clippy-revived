// A chat reply is prose, plus at most one block of pseudocode between lines of three backticks
// (the proxy removes every other fence). Split it so the block can be shown as a code block.
// Only ever used to choose what element to build; the text itself is still set with textContent.

export type ReplyPart = { kind: 'text' | 'pseudocode'; text: string };

export function splitReply(reply: string): ReplyPart[] {
  const parts: ReplyPart[] = [];
  let rest = reply;
  for (;;) {
    const m = /```[^\n]*\n?([\s\S]*?)```/.exec(rest);
    if (!m) break;
    const before = rest.slice(0, m.index).trim();
    if (before) parts.push({ kind: 'text', text: before });
    const body = (m[1] ?? '').replace(/^\n+|\s+$/g, '');
    if (body) parts.push({ kind: 'pseudocode', text: body });
    rest = rest.slice(m.index + m[0].length);
  }
  if (rest.trim() || !parts.length) parts.push({ kind: 'text', text: rest.trim() });
  return parts;
}
