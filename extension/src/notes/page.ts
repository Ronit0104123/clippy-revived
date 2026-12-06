import {
  isDue,
  markReviewed,
  nextReviewAt,
  type NoteEntry,
  type ProblemNote,
  problemUrl,
  sortNotes,
  NOTES_DIR,
} from '../core/notes';
import type { Access, SyncResult } from '../shared/notes-folder';
import { el } from '../ui/dom';
import { icon } from '../ui/icons';

// The mistake notes page: what's due for review, every note, and the folder they are saved to.
// All Chrome access goes through NotesApi, so the page can be tested in jsdom with a fake.

export type FolderState = { name: string; access: Access } | null;

export type NotesApi = {
  loadNotes(): Promise<ProblemNote[]>;
  saveNote(note: ProblemNote): Promise<void>;
  deleteNote(slug: string): Promise<void>;
  notesOn(): Promise<boolean>;
  setNotesOn(on: boolean): Promise<void>;
  folder(): Promise<FolderState>;
  /** False where Chrome has no folder picker. */
  canPick: boolean;
  /** Chrome's folder picker, then save the folder and write every note into it. */
  connect(): Promise<'ok' | 'cancelled'>;
  /** Chrome's "allow again" prompt, then sync. */
  allow(): Promise<SyncResult>;
  disconnect(): Promise<void>;
  sync(force?: boolean): Promise<SyncResult>;
  openProblem(url: string): void;
  /** Called when notes change elsewhere (a hint in another tab). */
  onChange(cb: () => void): void;
  now(): number;
};

const LEVEL = { 1: 'Nudge', 2: 'Approach', 3: 'Walkthrough' } as const;
const DIFFICULTY = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;
const SYNC_NOTE: Record<SyncResult, string> = {
  synced: 'Saved to your folder.',
  no_folder: 'Choose a folder first.',
  needs_permission: 'Chrome needs your OK to save there. Press Allow.',
  failed: "Couldn't save to the folder. Is it still there?",
};

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const day = (ms: number) => {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
};

export function mountNotes(container: HTMLElement, api: NotesApi) {
  let notes: ProblemNote[] | null = null;
  let on = true;
  let folder: FolderState = null;
  let note: string | null = null;
  let busy = false;

  const btn = (text: string, onClick: () => void, cls = 'btn', id?: string) =>
    el('button', {
      class: cls,
      text,
      attrs: { type: 'button', ...(id ? { 'data-testid': id } : {}) },
      on: { click: onClick },
    });

  async function act(work: () => Promise<string | null>) {
    if (busy) return;
    busy = true;
    try {
      note = await work();
    } catch {
      note = 'Something went wrong. Try again.';
    } finally {
      busy = false;
    }
    await load();
  }

  // ---------- folder ----------
  function folderBlock(): Node {
    const box = (children: Array<Node | null>) =>
      el('div', { class: 'problem', attrs: { 'data-testid': 'folder' } }, children);
    if (!api.canPick)
      return box([
        el('p', { class: 'title', text: 'Save to a folder' }),
        el('p', {
          class: 'hint',
          text: "This browser can't save to a folder. Your notes are still kept here.",
        }),
      ]);
    if (!folder)
      return box([
        el('p', { class: 'title', text: 'Save notes as Markdown files' }),
        el('p', {
          class: 'hint',
          text: `Pick a folder on this computer, like your Obsidian vault. Clippy keeps a ${NOTES_DIR} folder in it up to date. Nothing is uploaded.`,
        }),
        el('div', { class: 'actions' }, [
          btn(
            'Choose folder',
            () =>
              void act(async () =>
                (await api.connect()) === 'ok' ? 'Folder connected. Notes saved.' : null,
              ),
            'btn primary',
            'connect',
          ),
        ]),
      ]);
    const where = `${folder.name}/${NOTES_DIR}`;
    if (folder.access !== 'granted')
      return box([
        el('p', { class: 'title', text: `Saving to ${where} is paused` }),
        el('p', {
          class: 'hint',
          text: 'Chrome asks again after a restart. Notes made meanwhile are kept and saved once you allow it.',
        }),
        el('div', { class: 'actions' }, [
          btn(
            'Allow',
            () => void act(async () => SYNC_NOTE[await api.allow()]),
            'btn primary',
            'allow',
          ),
          btn('Choose another folder', () => void connectAgain(), 'btn', 'change'),
        ]),
      ]);
    return box([
      el('div', { class: 'solved' }, [
        icon('check', 16),
        el('span', { text: `Saving to ${where}` }),
      ]),
      el('div', { class: 'actions' }, [
        btn('Save now', () => void act(async () => SYNC_NOTE[await api.sync(true)]), 'btn', 'sync'),
        btn('Choose another folder', () => void connectAgain(), 'btn', 'change'),
        btn(
          'Stop saving there',
          () =>
            void act(async () => {
              await api.disconnect();
              return 'Stopped. The files already saved stay in the folder.';
            }),
          'btn',
          'disconnect',
        ),
      ]),
    ]);
  }

  const connectAgain = () =>
    act(async () => ((await api.connect()) === 'ok' ? 'Folder changed. Notes saved.' : null));

  // ---------- notes ----------
  function entryView(e: NoteEntry): Node {
    return el('div', { class: 'entry' }, [
      el('p', { class: 'host', text: `${day(e.at)} · ${LEVEL[e.level]}` }),
      e.line
        ? el('p', { class: 'line' }, [
            el('span', { text: `Line ${e.line}` }),
            e.lineText ? el('code', { text: e.lineText }) : null,
          ])
        : null,
      el('p', { text: e.hint }),
      e.steps.length
        ? el(
            'ul',
            {},
            e.steps.map((s) => el('li', { text: s })),
          )
        : null,
      e.runResult
        ? el('details', {}, [
            el('summary', { text: 'Failing test' }),
            el('pre', { class: 'raw', text: e.runResult }),
          ])
        : null,
    ]);
  }

  function noteCard(n: ProblemNote, now: number): Node {
    const due = isDue(n, now);
    const facts = [
      n.difficulty ? DIFFICULTY[n.difficulty] : null,
      `${n.entries.length} hint${n.entries.length === 1 ? '' : 's'}`,
      n.solvedAt ? 'Solved' : 'Not solved yet',
      due ? `Due ${day(nextReviewAt(n))}` : `Next review ${day(nextReviewAt(n))}`,
    ].filter((x): x is string => x !== null);
    return el('article', { class: 'problem', attrs: { 'data-testid': `note-${n.slug}` } }, [
      el('div', { class: 'row' }, [
        el('p', { class: 'title problem-name', text: n.title }),
        due ? el('span', { class: 'due', text: 'Review' }) : null,
      ]),
      el('p', { class: 'nums', text: facts.join(' · ') }),
      el('details', {}, [
        el('summary', { text: 'What went wrong' }),
        el('div', { class: 'stack' }, n.entries.map(entryView)),
      ]),
      el('div', { class: 'actions' }, [
        btn(
          'Open problem',
          () => api.openProblem(problemUrl(n.slug)),
          'btn small',
          `open-${n.slug}`,
        ),
        due
          ? btn(
              'Reviewed',
              () =>
                void act(async () => {
                  const next = markReviewed(n, api.now());
                  await api.saveNote(next);
                  return `Next review of ${n.title}: ${day(nextReviewAt(next))}.`;
                }),
              'btn small primary',
              `reviewed-${n.slug}`,
            )
          : null,
        btn(
          'Delete',
          () =>
            void act(async () => {
              await api.deleteNote(n.slug);
              return `Deleted ${n.title}.`;
            }),
          'btn small danger',
          `delete-${n.slug}`,
        ),
      ]),
    ]);
  }

  function render() {
    const now = api.now();
    const body: Array<Node | null> = [];
    const toggle = el('input', {
      attrs: {
        type: 'checkbox',
        role: 'switch',
        'aria-label': 'Keep mistake notes',
        id: 'notes-on',
      },
    });
    toggle.checked = on;
    toggle.addEventListener('change', () => {
      const v = toggle.checked;
      void act(async () => {
        await api.setNotesOn(v);
        return v ? 'Clippy keeps notes again.' : 'Clippy stopped keeping new notes.';
      });
    });
    body.push(
      el('header', {}, [
        el('h1', { text: 'Mistake notes' }),
        el('span', { class: 'grow' }),
        el('label', { class: 'switch' }, [
          toggle,
          el('span', { class: 'track' }, [el('span', { class: 'thumb' })]),
        ]),
      ]),
    );

    const panel: Array<Node | null> = [
      el('p', {
        class: 'hint',
        text: 'Every time Clippy gives you a hint on a LeetCode problem, the mistake is noted here, so you can come back to it later.',
      }),
      note ? el('p', { class: 'banner', text: note, attrs: { role: 'status' } }) : null,
      folderBlock(),
    ];

    if (!notes) panel.push(el('p', { class: 'hint', text: 'Loading…' }));
    else if (!notes.length)
      panel.push(
        el('div', { class: 'empty', attrs: { 'data-testid': 'empty' } }, [
          el('p', { class: 'big', text: 'No notes yet' }),
          el('p', {
            class: 'hint',
            text: on
              ? 'Take a hint on a LeetCode problem and it shows up here.'
              : 'Turn notes on to start keeping them.',
          }),
        ]),
      );
    else {
      const sorted = sortNotes(notes, now);
      const due = sorted.filter((n) => isDue(n, now));
      const rest = sorted.filter((n) => !isDue(n, now));
      if (due.length)
        panel.push(
          el('h2', { text: `Due for review (${due.length})` }),
          ...due.map((n) => noteCard(n, now)),
        );
      if (rest.length)
        panel.push(
          el('h2', { text: due.length ? `Later (${rest.length})` : `All notes (${rest.length})` }),
          ...rest.map((n) => noteCard(n, now)),
        );
    }
    body.push(el('section', { class: 'panel' }, panel));
    body.push(
      el('footer', {}, [
        icon('lock', 13),
        el('span', { text: 'Notes stay on this computer. Nothing is sent.' }),
      ]),
    );
    container.replaceChildren(el('div', { class: 'app' }, body));
  }

  async function load() {
    [notes, on, folder] = await Promise.all([api.loadNotes(), api.notesOn(), api.folder()]);
    render();
  }

  async function init() {
    render();
    await load();
    // Catch the folder up with anything noted while the page was closed.
    if (folder?.access === 'granted') void api.sync();
    api.onChange(() => void load());
  }

  return { init, render };
}
