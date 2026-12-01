import type { Extracted } from '../core/extract';
import type { FeedbackAction, HintMode, HintResponse } from '../shared/messages';
import { el } from '../ui/dom';
import { mascot } from '../ui/mascot';
import { TOKENS, TOKENS_DARK } from '../ui/tokens';

// The on-page helper card. States:
//   prompt → preview (exact text) → loading → hint ⇄ loading (bigger / reply) | error
// Every string from the page or the model is set with textContent.

export type HintCall = { ok: true; hint: HintResponse } | { ok: false; error: string };

export type WidgetHandlers = {
  onFeedback: (action: FeedbackAction) => void;
  /** Build the exact text that would be sent (called after "Yes"). */
  getPreview: () => Extracted;
  /** Send a request. The widget never talks to the network itself. */
  request: (req: {
    mode: HintMode;
    contextText: string;
    reply?: string;
    previous?: HintResponse;
  }) => Promise<HintCall>;
};

export const ERROR_COPY: Record<string, { title: string; body: string; retry: boolean }> = {
  not_configured: {
    title: 'Helper is not connected',
    body: 'The hint service is not set up yet. Check the connection in Clippy settings.',
    retry: false,
  },
  network: {
    title: "Couldn't reach the helper",
    body: 'Check your connection and try again.',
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
  'not allowed': {
    title: 'Clippy is paused here',
    body: 'Turn Clippy back on from the toolbar to ask for help.',
    retry: false,
  },
};
const FALLBACK_ERROR = {
  title: 'Something went wrong',
  body: 'Try again in a moment.',
  retry: true,
};

export const WIDGET_CSS = `
:host { all: initial; ${TOKENS} }
@media (prefers-color-scheme: dark) { :host { ${TOKENS_DARK} } }
* { box-sizing: border-box; }
.card {
  position: fixed; right: var(--s4); bottom: var(--s4); z-index: 2147483647;
  width: 352px; max-height: min(560px, calc(100vh - 48px)); overflow: auto;
  display: flex; flex-direction: column; gap: var(--s3);
  padding: var(--s3); border-radius: var(--radius-lg);
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  box-shadow: 0 8px 24px rgba(0,0,0,.16);
  font: 14px/1.5 var(--font);
  animation: enter var(--t);
}
@keyframes enter { from { opacity: 0; transform: translateY(8px); } }
@media (prefers-reduced-motion: reduce) { .card, .skeleton { animation: none !important; } * { transition: none !important; } }
.head { display: flex; align-items: flex-start; gap: var(--s2); }
.head .mascot { color: var(--muted); flex: none; }
.head .titles { flex: 1; min-width: 0; }
h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.4; }
.sub { margin: 0; color: var(--muted); font-size: 13px; }
.label { margin: 0 0 var(--s1); font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: .04em; }
button {
  font: 500 13px/1 var(--font); cursor: pointer; border-radius: var(--radius);
  padding: var(--s2) 12px; min-height: 32px;
  background: var(--bg); color: var(--text); border: 1px solid var(--border);
  transition: background var(--t), border-color var(--t);
}
button:hover { background: var(--surface); }
button:focus-visible, textarea:focus-visible, .chip:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button.primary:hover { background: var(--accent-strong); border-color: var(--accent-strong); }
button.quiet { border-color: transparent; color: var(--muted); padding-inline: var(--s2); }
button.quiet:hover { color: var(--text); background: var(--surface); }
button.icon { border: none; padding: var(--s1) var(--s2); min-height: 28px; color: var(--muted); font-size: 16px; }
button:disabled { opacity: .5; cursor: not-allowed; }
.row { display: flex; flex-wrap: wrap; gap: var(--s2); }
.row.end { justify-content: flex-end; }
.why { margin: 0; padding-left: var(--s3); color: var(--muted); font-size: 13px; }
pre.sent {
  margin: 0; max-height: 200px; overflow: auto; padding: var(--s2) 12px;
  background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  font: 12px/1.5 var(--mono); white-space: pre-wrap; word-break: break-word; color: var(--text);
}
.meta { font-size: 12px; color: var(--muted); margin: 0; }
.chips { display: flex; flex-direction: column; gap: var(--s2); }
.chip {
  text-align: left; line-height: 1.4; padding: var(--s2) 12px; border-radius: var(--radius);
  background: var(--surface); border: 1px solid var(--border); white-space: normal; height: auto;
}
.chip[aria-pressed="true"] { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
textarea {
  width: 100%; min-height: 64px; resize: vertical; padding: var(--s2) 12px;
  font: 13px/1.5 var(--font); color: var(--text); background: var(--bg);
  border: 1px solid var(--border); border-radius: var(--radius);
}
label.field { display: block; font-size: 13px; font-weight: 500; margin-bottom: var(--s1); }
ol.steps { margin: 0; padding-left: 0; list-style: none; counter-reset: s; display: grid; gap: var(--s2); }
ol.steps li { counter-increment: s; display: grid; grid-template-columns: 24px 1fr; gap: var(--s2); }
ol.steps li::before {
  content: counter(s); width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
  font-size: 12px; font-weight: 600; background: var(--surface); border: 1px solid var(--border);
}
.skeleton { height: 12px; border-radius: 4px; background: var(--surface); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .5; } }
.error h2 { color: var(--danger); }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
`;

export function createWidget(root: ShadowRoot | HTMLElement, h: WidgetHandlers) {
  const live = el('div', { class: 'sr', attrs: { 'aria-live': 'polite' } });
  root.append(live);

  let card: HTMLElement | null = null;
  let contextText = '';
  let current: HintResponse | undefined;
  let lastReq: Parameters<WidgetHandlers['request']>[0] | null = null;

  const announce = (s: string) => (live.textContent = s);

  function frame(
    title: string,
    sub: string | null,
    body: Node[],
    onClose: () => void,
  ): HTMLElement {
    const id = `clippy-title-${Math.random().toString(36).slice(2)}`;
    const node = el(
      'section',
      { class: 'card', attrs: { role: 'dialog', 'aria-labelledby': id } },
      [
        el('div', { class: 'head' }, [
          el('span', { class: 'mascot' }, [mascot(28)]),
          el('div', { class: 'titles' }, [
            el('h2', { text: title, attrs: { id } }),
            sub ? el('p', { class: 'sub', text: sub }) : null,
          ]),
          el('button', {
            class: 'icon',
            text: '×',
            attrs: { 'aria-label': 'Close', type: 'button' },
            on: { click: onClose },
          }),
        ]),
        ...body,
      ],
    );
    node.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') onClose();
    });
    return node;
  }

  function show(next: HTMLElement, focus = 'button.primary, button') {
    if (card) card.replaceWith(next);
    else root.append(next);
    card = next;
    // First selector that matches wins (a selector list would pick DOM order instead).
    for (const sel of focus.split(',')) {
      const target = next.querySelector<HTMLElement>(sel.trim());
      if (target) {
        target.focus();
        break;
      }
    }
  }

  function close() {
    card?.remove();
    card = null;
  }

  const btn = (text: string, onClick: () => void, cls = '') =>
    el('button', { class: cls, text, attrs: { type: 'button' }, on: { click: onClick } });

  // ---- 1. Prompt ----
  function showPrompt(evidence: string[]) {
    const dismiss = () => {
      h.onFeedback('no');
      close();
    };
    const why = el(
      'ul',
      { class: 'why', attrs: { hidden: '' } },
      evidence.map((e) => el('li', { text: e })),
    );
    const whyBtn = btn(
      'Why am I asking?',
      () => {
        const open = why.toggleAttribute('hidden') === false;
        whyBtn.setAttribute('aria-expanded', String(open));
      },
      'quiet',
    );
    whyBtn.setAttribute('aria-expanded', 'false');

    show(
      frame(
        'Looks tricky. Want help?',
        'Nothing leaves this tab unless you say yes.',
        [
          evidence.length ? why : null,
          el(
            'div',
            { class: 'row' },
            [
              btn(
                'Yes, help me',
                () => {
                  h.onFeedback('yes');
                  showPreview();
                },
                'primary',
              ),
              btn('No thanks', dismiss),
            ].filter(Boolean) as Node[],
          ),
          el(
            'div',
            { class: 'row' },
            [
              evidence.length ? whyBtn : null,
              btn(
                'Snooze 30 min',
                () => {
                  h.onFeedback('snooze');
                  close();
                },
                'quiet',
              ),
              btn(
                "Don't ask on this site",
                () => {
                  h.onFeedback('neverThisSite');
                  close();
                },
                'quiet',
              ),
            ].filter(Boolean) as Node[],
          ),
        ].filter(Boolean) as Node[],
        dismiss,
      ),
    );
    announce('Clippy: Looks tricky. Want help?');
  }

  // ---- 2. Preview: exactly what will be sent ----
  function showPreview() {
    const ex = h.getPreview();
    contextText = ex.text;
    current = undefined;
    const notes = [
      `${ex.text.length.toLocaleString()} characters`,
      ex.redactions ? `${ex.redactions} item${ex.redactions > 1 ? 's' : ''} redacted` : null,
      ex.truncated ? 'trimmed to fit' : null,
    ].filter(Boolean);
    show(
      frame(
        'This is exactly what will be sent',
        'Form fields are never read. Emails, card numbers and keys are removed.',
        [
          el('pre', {
            class: 'sent',
            text: ex.text,
            attrs: { tabindex: '0', 'aria-label': 'Text to be sent' },
          }),
          el('p', { class: 'meta', text: notes.join(' · ') }),
          el('div', { class: 'row end' }, [
            btn('Cancel', close),
            btn('Send', () => void run({ mode: 'first', contextText }), 'primary'),
          ]),
        ],
        close,
      ),
    );
  }

  // ---- 3. Loading ----
  function showLoading(label: string) {
    show(
      frame(
        label,
        null,
        [
          el('div', { attrs: { 'aria-busy': 'true' } }, [
            el('div', { class: 'skeleton' }),
            el('div', { class: 'skeleton' }),
            el('div', { class: 'skeleton' }),
          ]),
        ],
        close,
      ),
      'button',
    );
    // widths via CSSOM (page CSP can block style attributes)
    card?.querySelectorAll<HTMLElement>('.skeleton').forEach((s, i) => {
      s.style.width = ['90%', '75%', '60%'][i] ?? '80%';
      s.style.marginTop = i ? '8px' : '0';
    });
    announce(label);
  }

  async function run(req: Parameters<WidgetHandlers['request']>[0]) {
    lastReq = req;
    showLoading(req.mode === 'bigger' ? 'Getting a bigger hint…' : 'Thinking…');
    const res = await h.request(req);
    if (res.ok) showHint(res.hint);
    else showError(res.error);
  }

  // ---- 4. Hint ----
  function showHint(hint: HintResponse) {
    current = hint;
    let selected: string | null = hint.questions[0] ?? null;
    const textarea = el('textarea', {
      attrs: { id: 'clippy-reply', maxlength: '400', placeholder: 'Type your answer…' },
    });
    const sendReply = btn(
      'Send answer',
      () => {
        const answer = textarea.value.trim();
        if (!answer) return;
        const reply = (selected ? `Q: ${selected}\nA: ${answer}` : answer).slice(0, 500);
        void run({ mode: 'reply', contextText, reply, previous: hint });
      },
      'primary',
    );
    sendReply.disabled = true;
    textarea.addEventListener('input', () => (sendReply.disabled = !textarea.value.trim()));

    const chips = hint.questions.map((q, i) => {
      const chip = el('button', {
        class: 'chip',
        text: q,
        attrs: { type: 'button', 'aria-pressed': String(i === 0) },
      });
      chip.addEventListener('click', () => {
        selected = q;
        chipsEl
          .querySelectorAll('.chip')
          .forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
        textarea.focus();
      });
      return chip;
    });
    const chipsEl = el(
      'div',
      { class: 'chips', attrs: { role: 'group', 'aria-label': 'Questions to think about' } },
      chips,
    );

    show(
      frame(
        'Here are a few things to try',
        null,
        [
          el('div', {}, [el('p', { class: 'label', text: 'Think about' }), chipsEl]),
          el('div', {}, [
            el('label', {
              class: 'field',
              text: 'Your answer (optional)',
              attrs: { for: 'clippy-reply' },
            }),
            textarea,
            el('div', { class: 'row end' }, [sendReply]),
          ]),
          el('div', {}, [
            el('p', { class: 'label', text: 'Next steps' }),
            el(
              'ol',
              { class: 'steps' },
              hint.steps.map((s) => el('li', {}, [el('span', { text: s })])),
            ),
          ]),
          el('div', { class: 'row' }, [
            btn(
              'Bigger hint',
              () => {
                h.onFeedback('biggerHint');
                void run({ mode: 'bigger', contextText, previous: hint });
              },
              'primary',
            ),
            btn('Not helpful', () => {
              h.onFeedback('notHelpful');
              close();
            }),
            btn(
              "Don't ask again on this site",
              () => {
                h.onFeedback('neverThisSite');
                close();
              },
              'quiet',
            ),
          ]),
        ],
        close,
      ),
      '.chip',
    );
    announce(`Hint ready: ${hint.steps.length} steps.`);
  }

  // ---- 5. Error ----
  function showError(code: string) {
    const copy = ERROR_COPY[code] ?? FALLBACK_ERROR;
    const node = frame(
      copy.title,
      copy.body,
      [
        el(
          'div',
          { class: 'row end' },
          [
            btn('Close', close),
            copy.retry && lastReq
              ? btn('Try again', () => lastReq && void run(lastReq), 'primary')
              : null,
          ].filter(Boolean) as Node[],
        ),
      ],
      close,
    );
    node.classList.add('error');
    node.setAttribute('role', 'alertdialog');
    show(node);
    announce(copy.title);
  }

  return {
    showPrompt,
    close,
    isOpen: () => card !== null,
    /** for tests */
    current: () => current,
  };
}
