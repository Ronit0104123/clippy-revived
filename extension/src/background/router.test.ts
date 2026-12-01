import { describe, expect, it, vi } from 'vitest';
import { handleMessage, type RouterDeps, type SenderInfo } from './router';

const popup: SenderInfo = { fromThisExtension: true, context: 'popup', incognito: false };
const content: SenderInfo = { ...popup, context: 'content' };

function deps(enabled = true): RouterDeps & { setEnabled: ReturnType<typeof vi.fn> } {
  let state = enabled;
  return {
    getEnabled: async () => state,
    setEnabled: vi.fn(async (v: boolean) => {
      state = v;
    }),
  };
}

describe('handleMessage', () => {
  it('returns status', async () => {
    expect(await handleMessage({ type: 'getStatus' }, popup, deps(false))).toEqual({
      ok: true,
      status: { enabled: false },
    });
  });

  it('lets the popup toggle enabled', async () => {
    const d = deps(true);
    const r = await handleMessage({ type: 'setEnabled', enabled: false }, popup, d);
    expect(r).toEqual({ ok: true, status: { enabled: false } });
    expect(d.setEnabled).toHaveBeenCalledWith(false);
  });

  it('does not let a content script toggle enabled', async () => {
    const d = deps();
    const r = await handleMessage({ type: 'setEnabled', enabled: false }, content, d);
    expect(r).toEqual({ ok: false, error: 'sender not allowed' });
    expect(d.setEnabled).not.toHaveBeenCalled();
  });

  it('does not let the popup send content-only messages', async () => {
    const r = await handleMessage({ type: 'feedback', action: 'no' }, popup, deps());
    expect(r).toEqual({ ok: false, error: 'sender not allowed' });
  });

  it('rejects other extensions', async () => {
    const r = await handleMessage(
      { type: 'getStatus' },
      { ...popup, fromThisExtension: false },
      deps(),
    );
    expect(r).toEqual({ ok: false, error: 'unknown sender' });
  });

  it('rejects incognito senders before parsing', async () => {
    const r = await handleMessage({ type: 'getStatus' }, { ...content, incognito: true }, deps());
    expect(r).toEqual({ ok: false, error: 'incognito not supported' });
  });

  it('rejects malformed messages', async () => {
    const d = deps();
    for (const bad of [undefined, {}, { type: 'setEnabled', enabled: 1 }]) {
      expect(await handleMessage(bad, popup, d)).toEqual({ ok: false, error: 'invalid message' });
    }
    expect(d.setEnabled).not.toHaveBeenCalled();
  });
});
