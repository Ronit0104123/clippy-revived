import { ALLOWED_SENDERS, MessageSchema, type Result } from '../shared/messages';

// Pure message router: no chrome.* here. Sender facts and storage are injected so
// the trust-boundary logic is unit-testable.

export type SenderInfo = {
  /** true only when sender.id === chrome.runtime.id */
  fromThisExtension: boolean;
  /** 'content' when the message came from a tab, 'popup' for extension pages */
  context: 'popup' | 'content';
  incognito: boolean;
};

export type RouterDeps = {
  getEnabled: () => Promise<boolean>;
  setEnabled: (enabled: boolean) => Promise<void>;
};

const fail = (error: string): Result => ({ ok: false, error });

export async function handleMessage(
  raw: unknown,
  sender: SenderInfo,
  deps: RouterDeps,
): Promise<Result> {
  if (!sender.fromThisExtension) return fail('unknown sender');
  if (sender.incognito) return fail('incognito not supported');

  const parsed = MessageSchema.safeParse(raw);
  if (!parsed.success) return fail('invalid message');
  const msg = parsed.data;

  if (!ALLOWED_SENDERS[msg.type].includes(sender.context)) return fail('sender not allowed');

  switch (msg.type) {
    case 'getStatus':
      return { ok: true, status: { enabled: await deps.getEnabled() } };
    case 'setEnabled':
      await deps.setEnabled(msg.enabled);
      return { ok: true, status: { enabled: msg.enabled } };
    case 'struggleDetected':
    case 'hintRequest':
    case 'feedback':
      // Wired up in Tasks 4–6. Still validated + sender-checked above.
      return fail('not implemented');
  }
}
