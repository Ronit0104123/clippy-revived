import type { Parser } from '@lezer/common';
import { findLanguage, type ParserId } from '../core/languages';

// Grammars load only when a problem uses that language, so YouTube tabs never pay for them.

const LOADERS: Record<ParserId, () => Promise<Parser>> = {
  python: async () => (await import('@lezer/python')).parser,
  javascript: async () => (await import('@lezer/javascript')).parser.configure({ dialect: 'jsx' }),
  typescript: async () => (await import('@lezer/javascript')).parser.configure({ dialect: 'ts' }),
  java: async () => (await import('@lezer/java')).parser,
  cpp: async () => (await import('@lezer/cpp')).parser,
  php: async () => (await import('@lezer/php')).parser.configure({ top: 'Program' }),
  rust: async () => (await import('@lezer/rust')).parser,
  go: async () => (await import('@lezer/go')).parser,
  elixir: async () => (await import('lezer-elixir')).parser,
};

const ready = new Map<ParserId, Parser | null>();

export async function loadParser(language: string | null): Promise<Parser | null> {
  const id = findLanguage(language)?.parser;
  if (!id) return null;
  const have = ready.get(id);
  if (have !== undefined) return have;
  ready.set(id, null); // loading, or failed: the simpler checks still work
  try {
    ready.set(id, await LOADERS[id]());
  } catch {
    /* keep null */
  }
  return ready.get(id) ?? null;
}

/** The grammar if it is already loaded. Starts loading it otherwise. */
export function parserFor(language: string | null): Parser | null {
  const id = findLanguage(language)?.parser;
  if (!id) return null;
  if (!ready.has(id)) void loadParser(language);
  return ready.get(id) ?? null;
}
