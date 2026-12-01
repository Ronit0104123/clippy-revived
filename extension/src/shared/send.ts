import { ResultSchema, type Message, type Result } from './messages';

/** Send a typed message to the background and validate the reply. */
export async function send(message: Message): Promise<Result> {
  try {
    const reply: unknown = await chrome.runtime.sendMessage(message);
    const parsed = ResultSchema.safeParse(reply);
    return parsed.success ? parsed.data : { ok: false, error: 'invalid reply' };
  } catch {
    return { ok: false, error: 'background unreachable' };
  }
}
