// Opt-in sites beyond the static allow-list: the popup obtains the host permission
// (user gesture), then we register our content script for that origin only.

const idFor = (origin: string) => `site:${new URL(origin).host}`;

function contentScriptFiles(): string[] {
  return chrome.runtime.getManifest().content_scripts?.[0]?.js ?? [];
}

export async function enableSite(origin: string): Promise<boolean> {
  const pattern = `${new URL(origin).origin}/*`;
  if (!(await chrome.permissions.contains({ origins: [pattern] }))) return false;
  const id = idFor(origin);
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (!existing.length)
    await chrome.scripting.registerContentScripts([
      { id, matches: [pattern], js: contentScriptFiles(), runAt: 'document_idle' },
    ]);
  return true;
}

export async function disableSite(origin: string): Promise<void> {
  const id = idFor(origin);
  const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (existing.length) await chrome.scripting.unregisterContentScripts({ ids: [id] });
  await chrome.permissions.remove({ origins: [`${new URL(origin).origin}/*`] });
}
