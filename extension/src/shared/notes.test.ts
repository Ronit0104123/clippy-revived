import { describe, expect, it } from 'vitest';
import { hintLine, noteEntry, problemInfo } from '../content/notes';
import { addHint, MAX_NOTES, type ProblemNote } from '../core/notes';
import { type DirLike, writeNotes } from './notes-folder';
import { deleteNote, loadNote, loadNotes, noteKey, saveNote, updateNote } from './notes-store';

const T0 = new Date(2026, 11, 6, 9, 0).getTime();
const make = (slug: string, at = T0): ProblemNote =>
  addHint(
    null,
    { slug, title: slug, difficulty: 'medium', language: 'cpp', minutes: 5, failedRuns: 1 },
    { at, level: 1, hint: `hint for ${slug}`, steps: ['a', 'b'] },
    at,
  );

/** chrome.storage.local, in memory. */
function fakeArea() {
  const data: Record<string, unknown> = {};
  const area = {
    data,
    async get(keys: string | null) {
      if (keys === null) return { ...data };
      return keys in data ? { [keys]: data[keys] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, structuredClone(items));
    },
    async remove(keys: string | string[]) {
      for (const k of [keys].flat()) delete data[k];
    },
  };
  return area as unknown as chrome.storage.StorageArea & { data: Record<string, unknown> };
}

describe('notes in chrome.storage.local', () => {
  it('saves, loads, updates and deletes one key per problem', async () => {
    const area = fakeArea();
    await saveNote(make('two-sum'), area);
    expect(Object.keys(area.data)).toEqual(['note:two-sum']);
    expect((await loadNote('two-sum', area))?.title).toBe('two-sum');
    await updateNote('two-sum', (n) => (n ? { ...n, title: 'Two Sum' } : null), area);
    expect((await loadNotes(area)).map((n) => n.title)).toEqual(['Two Sum']);
    await deleteNote('two-sum', area);
    expect(await loadNotes(area)).toEqual([]);
  });

  it('ignores other keys, broken notes and bad slugs', async () => {
    const area = fakeArea();
    area.data.prefs = { enabled: true };
    area.data['progress:two-sum'] = { slug: 'two-sum' };
    area.data[noteKey('broken')] = { slug: 'broken' };
    await saveNote(make('ok'), area);
    expect((await loadNotes(area)).map((n) => n.slug)).toEqual(['ok']);
    expect(await loadNote('../prefs', area)).toBeNull();
  });

  it('an update that returns null changes nothing', async () => {
    const area = fakeArea();
    expect(await updateNote('none', () => null, area)).toBeNull();
    expect(area.data).toEqual({});
  });

  it(`keeps at most ${MAX_NOTES} notes, dropping the ones seen longest ago`, async () => {
    const area = fakeArea();
    for (let i = 0; i < MAX_NOTES; i++) area.data[noteKey(`p${i}`)] = make(`p${i}`, T0 + i);
    await saveNote(make('newest', T0 + MAX_NOTES), area);
    const slugs = (await loadNotes(area)).map((n) => n.slug);
    expect(slugs).toHaveLength(MAX_NOTES);
    expect(slugs).not.toContain('p0');
    expect(slugs).toContain('newest');
  });
});

/** A folder in memory, shaped like FileSystemDirectoryHandle. */
function fakeDir(name = 'vault') {
  const files = new Map<string, string>();
  let writes = 0;
  const dir = (path: string): DirLike => ({
    name: path.split('/').pop() ?? name,
    async getDirectoryHandle(n) {
      return dir(`${path}/${n}`);
    },
    async getFileHandle(n) {
      return {
        async createWritable() {
          let text = '';
          return {
            async write(d: string) {
              text += d;
            },
            async close() {
              writes++;
              files.set(`${path}/${n}`, text);
            },
          };
        },
      };
    },
    async removeEntry(n) {
      if (!files.delete(`${path}/${n}`)) throw new Error('NotFoundError');
    },
  });
  return { root: dir(name), files, writes: () => writes };
}

describe('writing notes into the picked folder', () => {
  it('writes Clippy/Mistakes.md and one file per problem', async () => {
    const f = fakeDir();
    const written = await writeNotes(f.root, [make('two-sum'), make('lru-cache')], {}, T0);
    expect([...f.files.keys()].sort()).toEqual([
      'vault/Clippy/Mistakes.md',
      'vault/Clippy/problems/lru-cache.md',
      'vault/Clippy/problems/two-sum.md',
    ]);
    expect(f.files.get('vault/Clippy/problems/two-sum.md')).toContain('# two-sum');
    expect(f.files.get('vault/Clippy/Mistakes.md')).toContain('## All problems (2)');
    expect(written).toEqual({ 'two-sum': T0, 'lru-cache': T0 });
  });

  it('rewrites only notes that changed, and removes files of deleted notes', async () => {
    const f = fakeDir();
    const a = make('two-sum');
    const b = make('lru-cache');
    const first = await writeNotes(f.root, [a, b], {}, T0);
    const before = f.writes();
    const changed = { ...a, title: 'Two Sum', updatedAt: T0 + 1 };
    await writeNotes(f.root, [changed], first, T0 + 1);
    expect(f.writes() - before).toBe(2); // the changed note and the index
    expect(f.files.get('vault/Clippy/problems/two-sum.md')).toContain('# Two Sum');
    expect(f.files.has('vault/Clippy/problems/lru-cache.md')).toBe(false);
  });

  it('a file already deleted by the user is not an error', async () => {
    const f = fakeDir();
    await expect(writeNotes(f.root, [], { gone: T0 }, T0)).resolves.toEqual({});
  });
});

describe('a hint becomes a note entry', () => {
  const hint = { hint: 'Line 3 resets the sum too early.', steps: ['a', 'b', 'c'] };

  it('takes the line from the reply, or from "line N" in its text', () => {
    expect(hintLine({ ...hint, line: 9 })).toBe(9);
    expect(hintLine(hint)).toBe(3);
    expect(hintLine({ hint: 'Think about duplicates.', steps: ['a', 'b'] })).toBeUndefined();
  });

  it('keeps the line text and the failing test, trimmed', () => {
    const e = noteEntry(
      hint,
      2,
      { code: '1: int s = 0;\n3: s = 0;', runResult: 'x'.repeat(900) },
      T0,
    );
    expect(e).toMatchObject({ at: T0, level: 2, line: 3, lineText: 's = 0;' });
    expect(e.runResult).toHaveLength(600);
  });

  it('takes the problem facts from LeetCode progress and the tab title', () => {
    const p = {
      slug: 'two-sum',
      difficulty: 'easy' as const,
      activeMs: 150_000,
      failedRuns: 3,
      solved: false,
      updatedAt: T0,
    };
    expect(problemInfo(p, '1. Two Sum - LeetCode', 'python3')).toEqual({
      slug: 'two-sum',
      title: '1. Two Sum',
      difficulty: 'easy',
      language: 'python3',
      minutes: 2,
      failedRuns: 3,
    });
  });
});
