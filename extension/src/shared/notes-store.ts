import { NOTE_PREFIX, overflow, parseNote, type ProblemNote, SlugSchema } from '../core/notes';

// Mistake notes in chrome.storage.local, one key per problem ("note:two-sum"). They stay when
// Chrome quits and go only when the extension is removed or the user deletes them.

type Area = Pick<chrome.storage.StorageArea, 'get' | 'set' | 'remove'>;
const local = (): Area => chrome.storage.local;

export const noteKey = (slug: string) => `${NOTE_PREFIX}${slug}`;
export const isNoteKey = (key: string) => key.startsWith(NOTE_PREFIX);

export async function loadNotes(area: Area = local()): Promise<ProblemNote[]> {
  const all = (await area.get(null)) as Record<string, unknown>;
  return Object.entries(all)
    .filter(([k]) => isNoteKey(k))
    .map(([, v]) => parseNote(v))
    .filter((n): n is ProblemNote => n !== null);
}

export async function loadNote(slug: string, area: Area = local()): Promise<ProblemNote | null> {
  if (!SlugSchema.safeParse(slug).success) return null;
  const key = noteKey(slug);
  return parseNote(((await area.get(key)) as Record<string, unknown>)[key]);
}

export async function saveNote(note: ProblemNote, area: Area = local()): Promise<void> {
  await area.set({ [noteKey(note.slug)]: note });
  const drop = overflow(await loadNotes(area));
  if (drop.length) await area.remove(drop.map(noteKey));
}

export async function deleteNote(slug: string, area: Area = local()): Promise<void> {
  await area.remove(noteKey(slug));
}

/** Read, change and save one note. `change` returns null to leave it alone. */
export async function updateNote(
  slug: string,
  change: (note: ProblemNote | null) => ProblemNote | null,
  area: Area = local(),
): Promise<ProblemNote | null> {
  const next = change(await loadNote(slug, area));
  if (next) await saveNote(next, area);
  return next;
}
