import { handleMessage, type SenderInfo } from './router';

const ENABLED_KEY = 'enabled';

async function getEnabled(): Promise<boolean> {
  const stored = await chrome.storage.local.get(ENABLED_KEY);
  return stored[ENABLED_KEY] !== false; // default on
}

async function setEnabled(enabled: boolean): Promise<void> {
  await chrome.storage.local.set({ [ENABLED_KEY]: enabled });
  await renderBadge(enabled);
}

async function renderBadge(enabled: boolean): Promise<void> {
  await chrome.action.setBadgeText({ text: enabled ? 'ON' : 'OFF' });
  await chrome.action.setBadgeBackgroundColor({ color: enabled ? '#2e7d32' : '#757575' });
}

function senderInfo(sender: chrome.runtime.MessageSender): SenderInfo {
  return {
    fromThisExtension: sender.id === chrome.runtime.id,
    context: sender.tab ? 'content' : 'popup',
    incognito: sender.tab?.incognito ?? false,
  };
}

chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
  handleMessage(raw, senderInfo(sender), { getEnabled, setEnabled })
    .then(sendResponse)
    .catch(() => sendResponse({ ok: false, error: 'internal error' }));
  return true; // async response
});

const syncBadge = () => void getEnabled().then(renderBadge);
chrome.runtime.onInstalled.addListener(syncBadge);
chrome.runtime.onStartup.addListener(syncBadge);
