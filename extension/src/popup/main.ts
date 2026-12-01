import { TabStateSchema } from '../shared/messages';
import { send } from '../shared/send';
import { adoptCss } from '../ui/dom';
import { mountPopup, type PopupApi } from './app';
import { POPUP_CSS } from './styles';

// Chrome wiring for the popup. Everything UI-related lives in app.ts.

const pattern = (origin: string) => `${origin}/*`;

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
  hasOrigin: (origin) => chrome.permissions.contains({ origins: [pattern(origin)] }),
  requestOrigin: (origin) => chrome.permissions.request({ origins: [pattern(origin)] }),
  reloadTab: (tabId) => chrome.tabs.reload(tabId),
  now: Date.now,
  version: chrome.runtime.getManifest().version,
};

adoptCss(document, POPUP_CSS);
const app = document.getElementById('app');
if (app) {
  const popup = mountPopup(app, api);
  void popup.init().then(() => setInterval(() => void popup.poll(), 1000));
}
