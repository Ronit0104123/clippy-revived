// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addHint, type ProblemNote } from '../core/notes';
import { type FolderState, mountNotes, type NotesApi } from './page';

const DAY = 24 * 60 * 60_000;
const T0 = new Date(2026, 11, 6, 9, 0).getTime();

const note = (slug: string, title: string, at: number): ProblemNote =>
  addHint(
    null,
    { slug, title, difficulty: 'medium', language: 'python3', minutes: 18, failedRuns: 2 },
    {
      at,
      level: 1,
      hint: 'Line 5 never shrinks the window <b>.',
      steps: ['Trace "abba" by hand', 'Watch left'],
      line: 5,
      lineText: 'left = i',
      runResult: 'Input: s = "abba"\nOutput: 3\nExpected: 2',
    },
    at,
  );

function fake(over: Partial<NotesApi> = {}, start: ProblemNote[] = []) {
  let notes = [...start];
  let on = true;
  let folder: FolderState = null;
  const api: NotesApi = {
    loadNotes: vi.fn(async () => notes),
    saveNote: vi.fn(async (n: ProblemNote) => {
      notes = [...notes.filter((x) => x.slug !== n.slug), n];
    }),
    deleteNote: vi.fn(async (slug: string) => {
      notes = notes.filter((x) => x.slug !== slug);
    }),
    notesOn: async () => on,
    setNotesOn: vi.fn(async (v: boolean) => {
      on = v;
    }),
    folder: async () => folder,
    canPick: true,
    connect: vi.fn(async () => {
      folder = { name: 'vault', access: 'granted' };
      return 'ok' as const;
    }),
    allow: vi.fn(async () => {
      folder = { name: 'vault', access: 'granted' };
      return 'synced' as const;
    }),
    disconnect: vi.fn(async () => {
      folder = null;
    }),
    sync: vi.fn(async () => 'synced' as const),
    openProblem: vi.fn(),
    onChange: vi.fn(),
    now: () => T0 + 2 * DAY,
    ...over,
  };
  return { api, setFolder: (f: FolderState) => (folder = f) };
}

const flush = () => new Promise((r) => setTimeout(r, 0));
let root: HTMLElement;
beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement('div');
  document.body.append(root);
});
const byId = (id: string) => root.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = async (id: string) => {
  byId(id)!.click();
  await flush();
  await flush();
};

describe('notes page', () => {
  it('says what it is for when there are no notes yet', async () => {
    const { api } = fake();
    await mountNotes(root, api).init();
    expect(byId('empty')?.textContent).toContain('No notes yet');
    expect(root.textContent).toContain('Nothing is sent');
  });

  it('lists due notes first, with the mistake as plain text', async () => {
    const due = note('longest-substring', 'Longest Substring', T0);
    const fresh = note('two-sum', 'Two Sum', T0 + 2 * DAY - 1000);
    const { api } = fake({}, [fresh, due]);
    await mountNotes(root, api).init();
    const headings = [...root.querySelectorAll('h2')].map((h) => h.textContent);
    expect(headings).toEqual(['Due for review (1)', 'Later (1)']);
    const card = byId('note-longest-substring')!;
    expect(card.textContent).toContain('Medium · 1 hint · Not solved yet · Due');
    expect(card.textContent).toContain('Line 5');
    expect(card.querySelector('code')?.textContent).toBe('left = i');
    // Model text is text, never markup.
    expect(card.textContent).toContain('never shrinks the window <b>.');
    expect(card.querySelector('b')).toBeNull();
    expect(byId('reviewed-two-sum')).toBeNull();
  });

  it('"Reviewed" pushes the next review out and saves it', async () => {
    const { api } = fake({}, [note('two-sum', 'Two Sum', T0)]);
    await mountNotes(root, api).init();
    await click('reviewed-two-sum');
    expect(api.saveNote).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'two-sum', reviews: 1, reviewedAt: T0 + 2 * DAY }),
    );
    expect(root.textContent).toContain('Next review of Two Sum');
    expect(root.querySelector('h2')?.textContent).toBe('All notes (1)');
  });

  it('opens the problem on LeetCode and deletes a note', async () => {
    const { api } = fake({}, [note('two-sum', 'Two Sum', T0)]);
    await mountNotes(root, api).init();
    await click('open-two-sum');
    expect(api.openProblem).toHaveBeenCalledWith('https://leetcode.com/problems/two-sum/');
    await click('delete-two-sum');
    expect(api.deleteNote).toHaveBeenCalledWith('two-sum');
    expect(byId('empty')).not.toBeNull();
  });

  it('connects a folder, then offers to save now, change it or stop', async () => {
    const { api } = fake();
    await mountNotes(root, api).init();
    expect(byId('folder')?.textContent).toContain('like your Obsidian vault');
    await click('connect');
    expect(api.connect).toHaveBeenCalled();
    expect(byId('folder')?.textContent).toContain('Saving to vault/Clippy');
    await click('sync');
    expect(api.sync).toHaveBeenCalledWith(true);
    expect(root.textContent).toContain('Saved to your folder.');
    await click('disconnect');
    expect(api.disconnect).toHaveBeenCalled();
    expect(byId('connect')).not.toBeNull();
  });

  it('after a restart, asks to allow the folder again', async () => {
    const { api, setFolder } = fake();
    setFolder({ name: 'vault', access: 'prompt' });
    await mountNotes(root, api).init();
    expect(api.sync).not.toHaveBeenCalled();
    expect(byId('folder')?.textContent).toContain('Saving to vault/Clippy is paused');
    await click('allow');
    expect(api.allow).toHaveBeenCalled();
    expect(byId('folder')?.textContent).toContain('Saving to vault/Clippy');
  });

  it('catches the folder up on open when access is still granted', async () => {
    const { api, setFolder } = fake();
    setFolder({ name: 'vault', access: 'granted' });
    await mountNotes(root, api).init();
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('a cancelled picker changes nothing', async () => {
    const { api } = fake({ connect: vi.fn(async () => 'cancelled' as const) });
    await mountNotes(root, api).init();
    await click('connect');
    expect(byId('connect')).not.toBeNull();
    expect(root.querySelector('.banner')).toBeNull();
  });

  it('says so where Chrome has no folder picker', async () => {
    const { api } = fake({ canPick: false });
    await mountNotes(root, api).init();
    expect(byId('folder')?.textContent).toContain("can't save to a folder");
    expect(byId('connect')).toBeNull();
  });

  it('the switch turns notes off', async () => {
    const { api } = fake();
    await mountNotes(root, api).init();
    root.querySelector<HTMLInputElement>('#notes-on')!.click();
    await flush();
    await flush();
    expect(api.setNotesOn).toHaveBeenCalledWith(false);
    expect(root.textContent).toContain('stopped keeping new notes');
    expect(root.querySelector<HTMLInputElement>('#notes-on')!.checked).toBe(false);
  });

  it('reloads when notes change in another tab', async () => {
    const { api } = fake();
    await mountNotes(root, api).init();
    expect(api.onChange).toHaveBeenCalledTimes(1);
  });
});
