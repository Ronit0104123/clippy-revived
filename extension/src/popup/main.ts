import {
  AskNowResultSchema,
  type AskNowResult,
  type OpenChatResult,
  OpenChatResultSchema,
  TabStateSchema,
} from '../shared/messages';
import { send } from '../shared/send';
import { adoptCss } from '../ui/dom';
import { mountPopup, type PopupApi } from './app';
import { POPUP_CSS } from './styles';

// Chrome wiring for the popup. Everything UI-related lives in app.ts.

const api: PopupApi = {
  send,
  async activeTab() {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    return { id: t?.id, url: t?.url };
  },
  async tabState(tabId) {
    try {
      const reply: unknown = await chrome.tabs.sendMessage(tabId, { type: 'getTabState' });
      const parsed = TabStateSchema.safeParse(reply);
      return parsed.success ? parsed.data : null;
    } catch {
      return null; // no content script in that tab
    }
  },
  async askNow(tabId): Promise<AskNowResult> {
    try {
      const reply: unknown = await chrome.tabs.sendMessage(tabId, { type: 'askNow' });
      const parsed = AskNowResultSchema.safeParse(reply);
      return parsed.success ? parsed.data : { ok: false, reason: 'no_page' };
    } catch {
      // No content script in that tab, e.g. it was open before the extension was installed.
      return { ok: false, reason: 'no_page' };
    }
  },
  async openChat(tabId): Promise<OpenChatResult> {
    try {
      const reply: unknown = await chrome.tabs.sendMessage(tabId, { type: 'openChat' });
      const parsed = OpenChatResultSchema.safeParse(reply);
      return parsed.success ? parsed.data : { ok: false, reason: 'no_page' };
    } catch {
      return { ok: false, reason: 'no_page' };
    }
  },
  reloadTab: (tabId) => chrome.tabs.reload(tabId),
  // Clicking the toolbar button lets the popup add Clippy to this one tab (activeTab), so a
  // tab that was open before Clippy was installed or updated works without a reload.
  async startTab(tabId) {
    const files = chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
    if (!files.length) return false;
    try {
      await chrome.scripting.executeScript({ target: { tabId }, files });
      return true;
    } catch {
      return false;
    }
  },
  now: Date.now,
  version: chrome.runtime.getManifest().version,
};

adoptCss(document, POPUP_CSS);
const app = document.getElementById('app');
if (app) {
  const popup = mountPopup(app, api);
  void popup.init().then(() => setInterval(() => void popup.poll(), 1000));
}
