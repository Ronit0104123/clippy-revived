import { POPUP_CSS } from '../popup/styles';
import { parsePrefs } from '../core/prefs';
import { send } from '../shared/send';
import {
  access,
  canPickFolder,
  forgetFolder,
  loadFolder,
  pickFolder,
  saveFolder,
  syncFolder,
} from '../shared/notes-folder';
import { deleteNote, isNoteKey, loadNotes, saveNote } from '../shared/notes-store';
import { adoptCss } from '../ui/dom';
import { mountNotes, type NotesApi } from './page';

// Chrome wiring for the notes page. Everything UI-related lives in page.ts.

const NOTES_CSS = `
${POPUP_CSS}
body.page { width: auto; max-height: none; }
body.page .app { max-width: 680px; max-height: none; margin: 0 auto; padding: 24px 0 40px; }
body.page header { padding: 8px 20px; }
body.page h1 { font-size: 20px; }
body.page .panel { padding: 4px 20px 20px; overflow: visible; }
body.page footer { display: flex; gap: 6px; align-items: center; padding: 0 20px; color: var(--muted); font-size: 12.5px; }
.due { flex: none; padding: 2px 8px; border-radius: 10px; background: var(--accent-soft); color: var(--accent-strong); font-size: 12px; font-weight: 500; }
.entry { display: grid; gap: 6px; padding-top: 10px; }
.entry ul { margin: 0; padding-left: 20px; color: var(--muted); font-size: 13px; }
.line { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; font-size: 13px; }
.line span { font-weight: 500; }
.line code { padding: 1px 6px; border-radius: 4px; background: var(--code-bg); font: 12px/1.5 var(--mono); overflow-wrap: anywhere; }
`;

const load = () => loadNotes();

const api: NotesApi = {
  loadNotes: load,
  saveNote: (n) => saveNote(n),
  deleteNote: (slug) => deleteNote(slug),
  async notesOn() {
    return parsePrefs((await chrome.storage.local.get('prefs')).prefs).notes;
  },
  async setNotesOn(on) {
    await send({ type: 'setNotes', on });
  },
  async folder() {
    const dir = await loadFolder();
    return dir ? { name: dir.name, access: await access(dir) } : null;
  },
  canPick: canPickFolder(),
  async connect() {
    const dir = await pickFolder();
    if (!dir) return 'cancelled';
    await saveFolder(dir);
    await syncFolder(load, { force: true });
    return 'ok';
  },
  allow: () => syncFolder(load, { ask: true, force: true }),
  disconnect: () => forgetFolder(),
  sync: (force) => syncFolder(load, { force: !!force }),
  openProblem(url) {
    void chrome.tabs.create({ url });
  },
  onChange(cb) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && Object.keys(changes).some(isNoteKey)) cb();
    });
  },
  now: Date.now,
};

adoptCss(document, NOTES_CSS);
const app = document.getElementById('app');
if (app) void mountNotes(app, api).init();
