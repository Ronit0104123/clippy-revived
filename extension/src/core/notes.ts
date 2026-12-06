import { z } from 'zod';

// Mistake notes: every AI hint on a LeetCode problem becomes a revision note. Pure: no chrome.*,
// no files. The extension keeps notes in chrome.storage.local, and can also write them as
// Markdown into a folder the user picked (an Obsidian vault, say). Nothing here is ever sent.

export const NOTE_PREFIX = 'note:';
/** Hints kept per problem; the oldest drop off. */
export const MAX_ENTRIES = 20;
/** Problems kept; the ones seen longest ago drop off. */
export const MAX_NOTES = 500;
/** Days between reviews: after the 1st, 2nd, 3rd and every later review. */
export const REVIEW_DAYS = [1, 3, 7, 21] as const;
const DAY_MS = 24 * 60 * 60_000;

/** The folder Clippy writes into, inside the one the user picked. */
export const NOTES_DIR = 'Clippy';
export const PROBLEMS_DIR = 'problems';
export const INDEX_FILE = 'Mistakes.md';

const LEVEL_NAME = { 1: 'Nudge', 2: 'Approach', 3: 'Walkthrough' } as const;
const DIFFICULTY_NAME = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;

export const SlugSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/);

export const NoteEntrySchema = z.object({
  at: z.number(),
  level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  hint: z.string().min(1).max(600),
  steps: z.array(z.string().max(300)).max(4),
  /** The line the hint pointed at, and what was on it. */
  line: z.number().int().min(1).max(9999).optional(),
  lineText: z.string().max(300).optional(),
  /** The failing run it was about. */
  runResult: z.string().max(600).optional(),
});
export type NoteEntry = z.infer<typeof NoteEntrySchema>;

export const ProblemNoteSchema = z.object({
  slug: SlugSchema,
  title: z.string().min(1).max(200),
  difficulty: z.enum(['easy', 'medium', 'hard']).nullable(),
  language: z.string().max(30).nullable(),
  firstAt: z.number(),
  lastAt: z.number(),
  /** Changes every time the note does, so a folder sync knows what to rewrite. */
  updatedAt: z.number(),
  solvedAt: z.number().nullable(),
  minutes: z.number().int().min(0),
  failedRuns: z.number().int().min(0),
  entries: z.array(NoteEntrySchema).max(MAX_ENTRIES),
  reviews: z.number().int().min(0),
  reviewedAt: z.number().nullable(),
});
export type ProblemNote = z.infer<typeof ProblemNoteSchema>;

/** What the page knows about the problem when a hint arrives. */
export type ProblemInfo = Pick<
  ProblemNote,
  'slug' | 'title' | 'difficulty' | 'language' | 'minutes' | 'failedRuns'
>;

/** Built from the slug (which only allows a-z, 0-9 and -), never stored. */
export const problemUrl = (slug: string) => `https://leetcode.com/problems/${slug}/`;

export const parseNote = (raw: unknown): ProblemNote | null => {
  const p = ProblemNoteSchema.safeParse(raw);
  return p.success ? p.data : null;
};

/** "Two Sum - LeetCode" → "Two Sum"; falls back to the slug in words. */
export function problemTitle(docTitle: string, slug: string): string {
  const t = docTitle.replace(/\s+-\s+LeetCode\s*$/i, '').trim();
  if (t && !/^leetcode$/i.test(t)) return t.slice(0, 200);
  return slug
    .split('-')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/** The text on a numbered line of the code we sent ("7: for i in ..."). */
export function lineOf(numberedCode: string | undefined, line: number | undefined): string | null {
  if (!numberedCode || !line) return null;
  const m = new RegExp(`^${line}: ?(.*)$`, 'm').exec(numberedCode);
  const text = m?.[1]?.trim();
  return text ? text.slice(0, 300) : null;
}

/** A hint was shown: add it to the problem's note (made on the first one). */
export function addHint(
  note: ProblemNote | null,
  info: ProblemInfo,
  entry: NoteEntry,
  now: number,
): ProblemNote {
  const base: ProblemNote = note ?? {
    ...info,
    firstAt: now,
    lastAt: now,
    updatedAt: now,
    solvedAt: null,
    entries: [],
    reviews: 0,
    reviewedAt: null,
  };
  // The same hint twice (the card and the side panel both asked) is one mistake.
  const last = base.entries[base.entries.length - 1];
  const repeat = last && last.hint === entry.hint;
  return {
    ...base,
    title: info.title,
    difficulty: info.difficulty ?? base.difficulty,
    language: info.language ?? base.language,
    minutes: Math.max(base.minutes, info.minutes),
    failedRuns: Math.max(base.failedRuns, info.failedRuns),
    lastAt: now,
    updatedAt: now,
    entries: repeat ? base.entries : [...base.entries, entry].slice(-MAX_ENTRIES),
  };
}

/** LeetCode accepted it. Only the first time counts. */
export function markSolved(note: ProblemNote, now: number): ProblemNote {
  return note.solvedAt ? note : { ...note, solvedAt: now, updatedAt: now };
}

export function markReviewed(note: ProblemNote, now: number): ProblemNote {
  return { ...note, reviews: note.reviews + 1, reviewedAt: now, updatedAt: now };
}

export function nextReviewAt(note: ProblemNote): number {
  const days = REVIEW_DAYS[Math.min(note.reviews, REVIEW_DAYS.length - 1)]!;
  return (note.reviewedAt ?? note.lastAt) + days * DAY_MS;
}

export const isDue = (note: ProblemNote, now: number) => nextReviewAt(note) <= now;

/** Due first (oldest due on top), then everything else by when it was last seen. */
export function sortNotes(notes: ProblemNote[], now: number): ProblemNote[] {
  return [...notes].sort((a, b) => {
    const da = isDue(a, now);
    const db = isDue(b, now);
    if (da !== db) return da ? -1 : 1;
    return da ? nextReviewAt(a) - nextReviewAt(b) : b.lastAt - a.lastAt;
  });
}

/** Which stored notes to drop so at most MAX_NOTES remain: the ones seen longest ago. */
export function overflow(notes: ProblemNote[]): string[] {
  if (notes.length <= MAX_NOTES) return [];
  return [...notes]
    .sort((a, b) => a.lastAt - b.lastAt)
    .slice(0, notes.length - MAX_NOTES)
    .map((n) => n.slug);
}

// ---------- Markdown ----------

const pad = (n: number) => String(n).padStart(2, '0');
/** 2026-12-06, in the user's own time zone. */
export const isoDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const shortDay = (ms: number) => {
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
const clock = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * Text from the model or the page, made safe for a Markdown note: no HTML (a note viewer may
 * render it), no line breaks that would start a heading or a list.
 */
export function mdText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\s*\n\s*/g, ' ')
    .trim();
}

/** Inline code that can't be closed early by backticks inside it. */
export function inlineCode(s: string): string {
  const longest = Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length));
  const ticks = '`'.repeat(longest + 1);
  const pad = s.startsWith('`') || s.endsWith('`') ? ' ' : '';
  return `${ticks}${pad}${s}${pad}${ticks}`;
}

/** A fenced block that can't be closed early by a fence inside it. */
export function fenced(s: string, lang = 'text'): string {
  const longest = Math.max(0, ...(s.match(/`{3,}/g) ?? []).map((r) => r.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}${lang}\n${s.replace(/\r/g, '')}\n${fence}`;
}

/** A table cell: one line, no pipes. */
const cell = (s: string) => mdText(s).replace(/\|/g, '\\|');

const yaml = (s: string) => JSON.stringify(s);

export const noteFileName = (note: Pick<ProblemNote, 'slug'>) => `${note.slug}.md`;

function statusLine(note: ProblemNote): string {
  const n = note.entries.length;
  const hints = `${n} hint${n === 1 ? '' : 's'}`;
  return note.solvedAt ? `Solved after ${hints}` : `Not solved yet · ${hints}`;
}

export function renderNote(note: ProblemNote): string {
  const facts = [
    `[Open on LeetCode](${problemUrl(note.slug)})`,
    note.difficulty ? DIFFICULTY_NAME[note.difficulty] : null,
    note.language ? mdText(note.language) : null,
    statusLine(note),
    note.minutes ? `${note.minutes} min` : null,
    note.failedRuns ? `${note.failedRuns} failed run${note.failedRuns === 1 ? '' : 's'}` : null,
  ].filter(Boolean);

  const entries = note.entries.flatMap((e) => [
    `### ${shortDay(e.at)}, ${clock(e.at)} · ${LEVEL_NAME[e.level]}`,
    '',
    ...(e.line ? [`**Line ${e.line}**${e.lineText ? `: ${inlineCode(e.lineText)}` : ''}`, ''] : []),
    mdText(e.hint),
    '',
    ...(e.steps.length ? [...e.steps.map((s) => `- ${mdText(s)}`), ''] : []),
    ...(e.runResult ? ['Failing test:', '', fenced(e.runResult), ''] : []),
  ]);

  const firstLine = note.entries.find((e) => e.line)?.line;
  return [
    '---',
    `title: ${yaml(note.title)}`,
    `url: ${yaml(problemUrl(note.slug))}`,
    `difficulty: ${note.difficulty ?? 'unknown'}`,
    ...(note.language ? [`language: ${yaml(note.language)}`] : []),
    `status: ${note.solvedAt ? 'solved' : 'unsolved'}`,
    `hints: ${note.entries.length}`,
    `first_seen: ${isoDay(note.firstAt)}`,
    `last_seen: ${isoDay(note.lastAt)}`,
    `reviews: ${note.reviews}`,
    `next_review: ${isoDay(nextReviewAt(note))}`,
    `tags: [clippy, leetcode${note.difficulty ? `, ${note.difficulty}` : ''}]`,
    '---',
    '',
    `# ${mdText(note.title)}`,
    '',
    facts.join(' · '),
    '',
    '## What went wrong',
    '',
    ...entries,
    '## When you review it',
    '',
    '- [ ] Solve it again from scratch, without hints',
    firstLine
      ? `- [ ] Say in one sentence why line ${firstLine} was wrong`
      : '- [ ] Say in one sentence what you missed the first time',
    '',
    '_Written by Clippy. Kept only on this computer._',
    '',
  ].join('\n');
}

export function renderIndex(notes: ProblemNote[], now: number): string {
  const sorted = sortNotes(notes, now);
  const due = sorted.filter((n) => isDue(n, now));
  const link = (n: ProblemNote) => `[${cell(n.title)}](${PROBLEMS_DIR}/${noteFileName(n)})`;
  const diff = (n: ProblemNote) => (n.difficulty ? DIFFICULTY_NAME[n.difficulty] : '–');
  return [
    '# Clippy mistake notes',
    '',
    `_Updated ${shortDay(now)}. One note per LeetCode problem you took a hint on._`,
    '',
    `## Due for review (${due.length})`,
    '',
    ...(due.length
      ? due.map((n) => `- ${link(n)} · ${diff(n)} · due ${shortDay(nextReviewAt(n))}`)
      : ['Nothing is due. Nice.']),
    '',
    `## All problems (${notes.length})`,
    '',
    '| Problem | Difficulty | Hints | Status | Last seen | Next review |',
    '| --- | --- | --- | --- | --- | --- |',
    ...[...notes]
      .sort((a, b) => b.lastAt - a.lastAt)
      .map(
        (n) =>
          `| ${link(n)} | ${diff(n)} | ${n.entries.length} | ${n.solvedAt ? 'Solved' : 'Not solved'} | ${isoDay(n.lastAt)} | ${isoDay(nextReviewAt(n))} |`,
      ),
    '',
  ].join('\n');
}
