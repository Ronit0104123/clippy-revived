import { createHandler } from './handler';
import { OpenAIProvider } from './provider';

export interface Env {
  OPENAI_API_KEY?: string;
  MODEL?: string;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const provider = env.OPENAI_API_KEY
      ? new OpenAIProvider(env.OPENAI_API_KEY, env.MODEL || 'gpt-4o-mini')
      : null;
    return createHandler({ provider, now: Date.now })(req);
  },
};
