import {
  INDEX_FILE,
  noteFileName,
  NOTES_DIR,
  type ProblemNote,
  PROBLEMS_DIR,
  renderIndex,
  renderNote,
} from '../core/notes';

// Writing mistake notes into a folder the user picked, with the File System Access API. The
// folder handle is kept in IndexedDB (chrome.storage can't hold it). Chrome lets Clippy touch
// that one folder only, and only while the user's permission lasts: after a restart it may have
// to be allowed again with one click. Works on extension pages and in the service worker.

/** The parts of FileSystemDirectoryHandle used here, so tests can pass a fake. */
export type DirLike = {
  readonly name: string;
  getDirectoryHandle(name: string, opts?: { create?: boolean }): Promise<DirLike>;
  getFileHandle(
    name: string,
    opts?: { create?: boolean },
  ): Promise<{
    createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
  }>;
  removeEntry(name: string): Promise<void>;
};

/** When each note was last written to the folder (its updatedAt then). */
export type Written = Record<string, number>;
export const WRITTEN_KEY = 'notesWritten';

async function writeFile(dir: DirLike, name: string, text: string): Promise<void> {
  const w = await (await dir.getFileHandle(name, { create: true })).createWritable();
  await w.write(text);
  await w.close();
}

/**
 * Bring the folder up to date: rewrite the notes that changed since the last sync, remove the
 * files of notes that were deleted, and rewrite the index. Returns the new Written map.
 */
export async function writeNotes(
  root: DirLike,
  notes: ProblemNote[],
  written: Written,
  now: number,
): Promise<Written> {
  const base = await root.getDirectoryHandle(NOTES_DIR, { create: true });
  const problems = await base.getDirectoryHandle(PROBLEMS_DIR, { create: true });
  const next: Written = {};
  for (const n of notes) {
    if (written[n.slug] !== n.updatedAt) await writeFile(problems, noteFileName(n), renderNote(n));
    next[n.slug] = n.updatedAt;
  }
  for (const slug of Object.keys(written)) {
    if (slug in next) continue;
    await problems.removeEntry(noteFileName({ slug })).catch(() => {}); // already gone is fine
  }
  await writeFile(base, INDEX_FILE, renderIndex(notes, now));
  return next;
}

// ---------- the saved folder (IndexedDB) ----------

const DB = 'clippy';
const STORE = 'handles';
const FOLDER = 'notesFolder';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await db();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = run(d.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    d.close();
  }
}

export const saveFolder = (dir: FileSystemDirectoryHandle) =>
  tx('readwrite', (s) => s.put(dir, FOLDER)).then(() => undefined);
export const forgetFolder = () => tx('readwrite', (s) => s.delete(FOLDER)).then(() => undefined);
export async function loadFolder(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const v = await tx('readonly', (s) => s.get(FOLDER));
    return v instanceof FileSystemDirectoryHandle ? v : null;
  } catch {
    return null;
  }
}

// ---------- permission ----------

export type Access = 'granted' | 'prompt' | 'denied';
type WithPermission = FileSystemDirectoryHandle & {
  queryPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(d: { mode: 'readwrite' }): Promise<PermissionState>;
};

/** Ask Chrome where things stand. `ask` shows Chrome's prompt: only from a click on a page. */
export async function access(dir: FileSystemDirectoryHandle, ask = false): Promise<Access> {
  const d = dir as WithPermission;
  try {
    const now = await d.queryPermission({ mode: 'readwrite' });
    if (now === 'granted' || !ask) return now;
    return await d.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

export const canPickFolder = () =>
  typeof (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

/** Chrome's folder picker. Null when the user cancels. Needs a click on an extension page. */
export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
  const pick = (
    globalThis as unknown as {
      showDirectoryPicker(o: { id: string; mode: 'readwrite' }): Promise<FileSystemDirectoryHandle>;
    }
  ).showDirectoryPicker;
  try {
    return await pick({ id: 'clippy-notes', mode: 'readwrite' });
  } catch {
    return null; // cancelled, or the picker isn't allowed here
  }
}

export type SyncResult = 'synced' | 'no_folder' | 'needs_permission' | 'failed';

let running: Promise<SyncResult> = Promise.resolve('synced');

/**
 * Write every note into the saved folder, if there is one and Chrome still allows it. Runs one at
 * a time. `ask` may show Chrome's permission prompt (only from a click on a page). `force`
 * rewrites every note, e.g. for a newly picked folder.
 */
export function syncFolder(
  load: () => Promise<ProblemNote[]>,
  opts: { ask?: boolean; force?: boolean; now?: () => number } = {},
): Promise<SyncResult> {
  const run = async (): Promise<SyncResult> => {
    const dir = await loadFolder();
    if (!dir) return 'no_folder';
    if ((await access(dir, opts.ask)) !== 'granted') return 'needs_permission';
    try {
      const stored = (await chrome.storage.local.get(WRITTEN_KEY))[WRITTEN_KEY];
      const written =
        !opts.force && stored && typeof stored === 'object' ? (stored as Written) : {};
      const next = await writeNotes(
        dir as unknown as DirLike,
        await load(),
        written,
        (opts.now ?? Date.now)(),
      );
      await chrome.storage.local.set({ [WRITTEN_KEY]: next });
      return 'synced';
    } catch {
      return 'failed';
    }
  };
  running = running.then(run, run);
  return running;
}
