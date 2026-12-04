import { isSnoozed, parsePrefs, type Prefs } from '../core/prefs';
import { type LastSent, LastSentSchema } from '../shared/messages';
import { checkProxy, sendChatToProxy, sendToProxy } from './proxy';
import { handleMessage, type RouterDeps, type SenderInfo } from './router';

const PREFS_KEY = 'prefs';

async function getPrefs(): Promise<Prefs> {
  const stored = await chrome.storage.local.get(PREFS_KEY);
  return parsePrefs(stored[PREFS_KEY]);
}

async function savePrefs(prefs: Prefs): Promise<void> {
  await chrome.storage.local.set({ [PREFS_KEY]: prefs });
}

// Session storage: cleared when the browser closes. "What was sent" lives here.
const session: RouterDeps['session'] = {
  async getLastSent() {
    const v = (await chrome.storage.session.get('lastSent')).lastSent;
    const parsed = LastSentSchema.safeParse(v);
    return parsed.success ? parsed.data : null;
  },
  async setLastSent(v: LastSent | null) {
    if (v) await chrome.storage.session.set({ lastSent: v });
    else await chrome.storage.session.remove('lastSent');
  },
  async getLastHintAt() {
    const v = (await chrome.storage.session.get('lastHintAt')).lastHintAt;
    return typeof v === 'number' ? v : 0;
  },
  async setLastHintAt(t: number) {
    await chrome.storage.session.set({ lastHintAt: t });
  },
  async getLastChatAt() {
    const v = (await chrome.storage.session.get('lastChatAt')).lastChatAt;
    return typeof v === 'number' ? v : 0;
  },
  async setLastChatAt(t: number) {
    await chrome.storage.session.set({ lastChatAt: t });
  },
};

const deps: RouterDeps = {
  getPrefs,
  savePrefs,
  now: Date.now,
  session,
  proxy: {
    send: (body) => sendToProxy(body),
    chat: (body) => sendChatToProxy(body),
    check: () => checkProxy(),
  },
};

async function renderBadge(): Promise<void> {
  const p = await getPrefs();
  const [text, color] = !p.enabled
    ? ['OFF', '#6b6f76']
    : isSnoozed(p, Date.now())
      ? ['zZ', '#8a5a00']
      : ['ON', '#0f766e'];
  await chrome.action.setBadgeText({ text });
  await chrome.action.setBadgeBackgroundColor({ color });
}

function hostOf(url: string | undefined): string | undefined {
  try {
    return url ? new URL(url).hostname : undefined;
  } catch {
    return undefined;
  }
}

function senderInfo(sender: chrome.runtime.MessageSender): SenderInfo {
  return {
    fromThisExtension: sender.id === chrome.runtime.id,
    // Extension pages (popup, or the popup opened in a tab) have our own origin;
    // anything else is a content script running inside a web page.
    context: sender.url?.startsWith(`chrome-extension://${chrome.runtime.id}/`)
      ? 'popup'
      : 'content',
    incognito: sender.tab?.incognito ?? false,
    tabHost: hostOf(sender.tab?.url),
  };
}

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  handleMessage(raw, senderInfo(sender), deps)
    .then(sendResponse)
    .catch(() => sendResponse({ ok: false, error: 'internal error' }))
    .finally(() => void renderBadge());
  return true; // async response
});

chrome.runtime.onInstalled.addListener(() => void renderBadge());
chrome.runtime.onStartup.addListener(() => void renderBadge());
