// What to tell the user when a request to the helper fails. Shared by the page card and the side panel.

export const ERROR_COPY: Record<string, { title: string; body: string; retry: boolean }> = {
  daily_limit: {
    title: 'Out of hints for today',
    body: 'The daily limit is used up. It resets at midnight UTC.',
    retry: false,
  },
  not_configured: {
    title: 'Helper is not connected',
    body: 'The hint service is not set up yet. Check Settings → Advanced in the Clippy popup.',
    retry: false,
  },
  no_consent: {
    title: 'Hints are off for this site',
    body: 'Turn on AI hints for this site in the Clippy popup, under Settings.',
    retry: false,
  },
  network: {
    title: "Couldn't reach the helper",
    body: 'Check your connection and try again.',
    retry: true,
  },
  timeout: {
    title: 'The helper took too long',
    body: 'It is busy right now. Try again in a moment.',
    retry: true,
  },
  rate_limited: {
    title: 'Too many requests',
    body: 'Give it a minute, then try again.',
    retry: true,
  },
  cooldown: { title: 'One moment', body: 'Wait a few seconds between requests.', retry: true },
  bad_response: {
    title: 'That answer was unusable',
    body: 'The helper replied with something unexpected. Try again.',
    retry: true,
  },
  no_page: {
    title: 'Reload this page',
    body: 'This page was open before Clippy. Reload it, then try again.',
    retry: false,
  },
  'not allowed': {
    title: 'Clippy is paused here',
    body: 'Turn Clippy back on from the toolbar to ask for help.',
    retry: false,
  },
};
export const FALLBACK_ERROR = {
  title: 'Something went wrong',
  body: 'Try again in a moment.',
  retry: true,
};
