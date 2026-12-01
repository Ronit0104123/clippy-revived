import type { Extracted } from '../core/extract';
import type { FeedbackAction, HintMode, HintResponse } from '../shared/messages';
import { contextView } from '../ui/context-view';
import { el } from '../ui/dom';
import { icon, type IconName } from '../ui/icons';
import { mascot } from '../ui/mascot';
import { CONTEXT_CSS, TOKENS, TOKENS_DARK } from '../ui/tokens';

// The on-page helper card. States:
//   prompt → review (exact text) → loading → hint ⇄ loading (bigger / reply) | error
// Every string from the page or the model is set with textContent.

export type HintCall = { ok: true; hint: HintResponse } | { ok: false; error: string };

type Req = { mode: HintMode; contextText: string; reply?: string; previous?: HintResponse };

export type WidgetHandlers = {
  onFeedback: (action: FeedbackAction) => void;
  /** Build the exact text that would be sent (called after "Yes"). */
  getPreview: () => Extracted;
  /** Send a request. The widget never talks to the network itself. */
  request: (req: Req) => Promise<HintCall>;
};

export const ERROR_COPY: Record<string, { title: string; body: string; retry: boolean }> = {
  not_configured: {
    title: 'Helper is not connected',
    body: 'The hint service is not set up yet. Check Settings → Hint service in the Clippy popup.',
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
${CONTEXT_CSS}
.card {
  position: fixed; right: var(--s4); bottom: var(--s4); z-index: 2147483647;
  width: 368px; max-height: min(600px, calc(100vh - 48px));
  display: flex; flex-direction: column;
  border-radius: var(--radius-xl); background: var(--bg); color: var(--text);
  border: 1px solid var(--border); box-shadow: var(--shadow);
  font: 14px/1.5 var(--font); overflow: hidden;
  animation: enter 180ms cubic-bezier(.2,.8,.2,1);
}
.card[hidden] { display: none; }
@keyframes enter { from { opacity: 0; transform: translateY(12px) scale(.98); } }
.scroll {
  overflow: auto; padding: 0 var(--s3) var(--s3); display: grid; gap: var(--s3);
  scrollbar-width: thin; scrollbar-color: var(--border-strong) transparent;
}
.head { display: flex; align-items: flex-start; gap: 12px; padding: var(--s3); }
.badge {
  flex: none; width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center;
  background: var(--accent-soft); color: var(--accent-strong);
}
.badge.danger { background: var(--danger-soft); color: var(--danger); }
.titles { flex: 1; min-width: 0; padding-top: 1px; }
h2 { margin: 0; font-size: 15px; font-weight: 600; line-height: 1.35; letter-spacing: -.005em; }
.sub { margin: 2px 0 0; color: var(--muted); font-size: 13px; line-height: 1.45; }
.tools { display: flex; gap: 2px; margin: -4px -6px 0 0; }
.stepper { display: flex; align-items: center; gap: 6px; padding: 0 var(--s3) 12px; font-size: 12px; color: var(--muted); }
.stepper .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--border-strong); }
.stepper .on { color: var(--text); font-weight: 600; }
.stepper .on .dot { background: var(--accent); }
.stepper .done .dot { background: var(--accent); opacity: .5; }
.stepper span { display: inline-flex; align-items: center; gap: 6px; }
.stepper .sep { width: 16px; height: 1px; background: var(--border-strong); }

button {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  font: 500 13px/1 var(--font); cursor: pointer; border-radius: var(--radius);
  padding: 0 14px; height: 34px; background: var(--bg); color: var(--text); border: 1px solid var(--border-strong);
  transition: background var(--t), border-color var(--t), color var(--t), transform var(--t);
}
button:hover { background: var(--surface); }
button:active { transform: translateY(1px); }
button:focus-visible, textarea:focus-visible, input:focus-visible, .q:focus-visible {
  outline: 2px solid var(--focus); outline-offset: 2px;
}
button.primary { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button.primary:hover { background: var(--accent-strong); border-color: var(--accent-strong); }
button.quiet { border-color: transparent; background: transparent; color: var(--muted); padding: 0 8px; }
button.quiet:hover { color: var(--text); background: var(--surface); }
button.tool { width: 28px; height: 28px; padding: 0; border: none; background: transparent; color: var(--muted); }
button.tool:hover { background: var(--surface); color: var(--text); }
button:disabled { opacity: .45; cursor: not-allowed; transform: none; }
.actions { display: flex; flex-wrap: wrap; gap: var(--s2); align-items: center; }
.actions.end { justify-content: flex-end; }
.actions .grow { flex: 1; }
.footer { border-top: 1px solid var(--border); padding: 12px var(--s3); background: var(--surface); }

.why {
  display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none;
}
.why li { font-size: 12px; padding: 2px 8px; border-radius: 99px; background: var(--surface); border: 1px solid var(--border); color: var(--muted); }
.disclosure .chev { transition: transform var(--t); }
.disclosure[aria-expanded="true"] .chev { transform: rotate(90deg); }

.meta { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 12px; color: var(--muted); }

.label { display: flex; align-items: center; gap: 6px; margin: 0 0 var(--s2); font-size: 12px; font-weight: 600; color: var(--muted); }
.qs { display: grid; gap: var(--s2); }
.q {
  all: unset; box-sizing: border-box; cursor: pointer; display: block; width: 100%;
  padding: 10px 12px; border-radius: var(--radius); border: 1px solid var(--border); background: var(--surface);
  font: 500 13px/1.45 var(--font); color: var(--text); transition: border-color var(--t), background var(--t);
}
.q:hover { border-color: var(--border-strong); }
.q[aria-expanded="true"] { border-color: var(--accent); background: var(--accent-soft); }
.reply { display: grid; gap: var(--s2); padding: var(--s2) 0 0; }
.reply[hidden] { display: none; }
textarea {
  width: 100%; min-height: 64px; resize: vertical; padding: var(--s2) 12px;
  font: 13px/1.5 var(--font); color: var(--text); background: var(--bg);
  border: 1px solid var(--border-strong); border-radius: var(--radius);
}
ol.steps { margin: 0; padding: 0; list-style: none; counter-reset: s; display: grid; gap: 2px; }
ol.steps li {
  counter-increment: s; position: relative; display: grid; grid-template-columns: 24px 1fr auto; gap: 10px;
  align-items: start; padding: 8px; border-radius: var(--radius); transition: background var(--t);
}
ol.steps li:hover { background: var(--surface); }
ol.steps li::before {
  content: counter(s); width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center;
  font: 600 12px/1 var(--font); color: var(--accent-strong); background: var(--accent-soft);
}
ol.steps li.done::before { content: '✓'; color: var(--on-accent); background: var(--accent); }
ol.steps li.done .step { color: var(--muted); text-decoration: line-through; text-decoration-color: var(--border-strong); }
ol.steps .step { padding-top: 2px; font-size: 13.5px; }
ol.steps input { width: 16px; height: 16px; margin: 4px 0 0; accent-color: var(--accent); cursor: pointer; }

.skeleton { height: 12px; border-radius: 6px; background: var(--surface-2); animation: pulse 1.2s ease-in-out infinite; }
@keyframes pulse { 50% { opacity: .45; } }
.thinking .badge svg { animation: bob 1.4s ease-in-out infinite; }
@keyframes bob { 50% { transform: translateY(-2px) rotate(-4deg); } }

.mini {
  position: fixed; right: var(--s4); bottom: var(--s4); z-index: 2147483647;
  height: 40px; padding: 0 14px 0 8px; border-radius: 99px; gap: 8px;
  background: var(--bg); color: var(--text); border: 1px solid var(--border); box-shadow: var(--shadow);
  font: 500 13px/1 var(--font);
}
.mini .badge { width: 28px; height: 28px; border-radius: 50%; }
.mini[hidden] { display: none; }
.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (prefers-reduced-motion: reduce) {
  .card, .skeleton, .thinking .badge svg { animation: none !important; }
  * { transition: none !important; }
}
`;

type Step = 1 | 2 | 3;
const STEPS = ['Ask', 'Review', 'Hint'];

export function createWidget(root: ShadowRoot | HTMLElement, h: WidgetHandlers) {
  const live = el('div', { class: 'sr', attrs: { 'aria-live': 'polite' } });
  const miniLabel = el('span');
  const mini = el(
    'button',
    { class: 'mini', attrs: { type: 'button', hidden: '', 'aria-label': 'Reopen Clippy' } },
    [el('span', { class: 'badge' }, [mascot(18)]), miniLabel],
  );
  root.append(live, mini);

  let card: HTMLElement | null = null;
  let contextText = '';
  let current: HintResponse | undefined;
  let lastReq: Req | null = null;

  const announce = (s: string) => (live.textContent = s);

  const btn = (text: string, onClick: () => void, cls = '', ic?: IconName, iconAfter = false) => {
    const b = el('button', { class: cls, attrs: { type: 'button' }, on: { click: onClick } });
    const label = document.createTextNode(text);
    if (ic && !iconAfter) b.append(icon(ic, 15));
    b.append(label);
    if (ic && iconAfter) b.append(icon(ic, 15));
    return b;
  };

  function stepper(step: Step) {
    const parts: Node[] = [];
    STEPS.forEach((name, i) => {
      if (i) parts.push(el('span', { class: 'sep' }));
      const n = (i + 1) as Step;
      parts.push(
        el('span', { class: n === step ? 'on' : n < step ? 'done' : '' }, [
          el('span', { class: 'dot' }),
          document.createTextNode(name),
        ]),
      );
    });
    return el(
      'div',
      { class: 'stepper', attrs: { 'aria-label': `Step ${step} of 3: ${STEPS[step - 1]}` } },
      parts,
    );
  }

  function frame(o: {
    title: string;
    sub?: string;
    step?: Step;
    body: Array<Node | null>;
    footer?: Node;
    onClose: () => void;
    badge?: Node;
    tone?: 'danger';
    mini: string;
  }): HTMLElement {
    const id = `clippy-title-${Math.random().toString(36).slice(2)}`;
    const node = el(
      'section',
      { class: 'card', attrs: { role: 'dialog', 'aria-labelledby': id } },
      [
        el('div', { class: 'head' }, [
          el('span', { class: o.tone === 'danger' ? 'badge danger' : 'badge' }, [
            o.badge ?? mascot(22),
          ]),
          el('div', { class: 'titles' }, [
            el('h2', { text: o.title, attrs: { id } }),
            o.sub ? el('p', { class: 'sub', text: o.sub }) : null,
          ]),
          el('div', { class: 'tools' }, [
            el(
              'button',
              {
                class: 'tool',
                attrs: { type: 'button', 'aria-label': 'Minimize' },
                on: { click: () => minimize(o.mini) },
              },
              [icon('minus', 16)],
            ),
            el(
              'button',
              {
                class: 'tool',
                attrs: { type: 'button', 'aria-label': 'Close' },
                on: { click: o.onClose },
              },
              [icon('x', 16)],
            ),
          ]),
        ]),
        o.step ? stepper(o.step) : null,
        el('div', { class: 'scroll' }, o.body),
        o.footer ? el('div', { class: 'footer' }, [o.footer]) : null,
      ],
    );
    node.addEventListener('keydown', (e) => {
      if ((e as KeyboardEvent).key === 'Escape') o.onClose();
    });
    return node;
  }

  function show(next: HTMLElement, focus = 'button.primary, button') {
    mini.hidden = true;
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

  function minimize(label: string) {
    if (!card) return;
    card.hidden = true;
    miniLabel.textContent = label;
    mini.hidden = false;
    mini.focus();
  }
  mini.addEventListener('click', () => {
    if (!card) return;
    card.hidden = false;
    mini.hidden = true;
    card.querySelector<HTMLElement>('button.primary, button')?.focus();
  });

  function close() {
    card?.remove();
    card = null;
    mini.hidden = true;
  }

  // ---- 1. Ask ----
  function showPrompt(evidence: string[]) {
    const dismiss = () => {
      h.onFeedback('no');
      close();
    };
    const why = el(
      'ul',
      { class: 'why', attrs: { hidden: '', id: 'clippy-why' } },
      evidence.map((e) => el('li', { text: e })),
    );
    const whyBtn = el(
      'button',
      {
        class: 'quiet disclosure',
        attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'clippy-why' },
      },
      [icon('chevron', 14), document.createTextNode('Why am I asking?')],
    );
    whyBtn.querySelector('svg')?.classList.add('chev');
    whyBtn.addEventListener('click', () => {
      const open = why.toggleAttribute('hidden') === false;
      whyBtn.setAttribute('aria-expanded', String(open));
    });

    show(
      frame({
        title: 'Looks tricky. Want help?',
        sub: 'Nothing leaves this tab unless you say yes.',
        mini: 'Want help?',
        onClose: dismiss,
        body: [
          el('div', { class: 'actions' }, [
            btn(
              'Yes, help me',
              () => {
                h.onFeedback('yes');
                showPreview();
              },
              'primary',
            ),
            btn('No thanks', dismiss),
          ]),
          evidence.length ? el('div', {}, [whyBtn, why]) : null,
        ],
        footer: el('div', { class: 'actions' }, [
          btn(
            'Snooze 30 min',
            () => {
              h.onFeedback('snooze');
              close();
            },
            'quiet',
            'clock',
          ),
          btn(
            "Don't ask on this site",
            () => {
              h.onFeedback('neverThisSite');
              close();
            },
            'quiet',
            'slash',
          ),
        ]),
      }),
    );
    announce('Clippy: Looks tricky. Want help?');
  }

  // ---- 2. Review: exactly what will be sent ----
  function showPreview() {
    const ex = h.getPreview();
    contextText = ex.text;
    current = undefined;
    const notes = [
      `${ex.text.length.toLocaleString()} characters`,
      ex.redactions
        ? `${ex.redactions} item${ex.redactions > 1 ? 's' : ''} removed`
        : 'nothing sensitive found',
      ex.truncated ? 'trimmed to fit' : null,
    ].filter(Boolean);
    show(
      frame({
        title: 'Review what will be sent',
        sub: 'Sent once to the hint service. Form fields are never read.',
        step: 2,
        mini: 'Review before sending',
        onClose: close,
        body: [
          contextView(ex.text, { testId: 'preview' }),
          el('p', { class: 'meta' }, [
            icon('lock', 14),
            document.createTextNode(notes.join(' · ')),
          ]),
        ],
        footer: el('div', { class: 'actions end' }, [
          btn('Cancel', close),
          btn('Send', () => void run({ mode: 'first', contextText }), 'primary', 'send', true),
        ]),
      }),
    );
  }

  // ---- 3. Loading ----
  function showLoading(label: string) {
    const bars = [0, 1, 2].map(() => el('div', { class: 'skeleton' }));
    const node = frame({
      title: label,
      sub: 'Usually a few seconds.',
      step: 3,
      mini: 'Thinking…',
      onClose: close,
      body: [el('div', { attrs: { 'aria-busy': 'true' } }, bars)],
    });
    node.classList.add('thinking');
    show(node, '.tool');
    bars.forEach((s, i) => {
      s.style.width = ['92%', '78%', '64%'][i] ?? '80%';
      s.style.marginTop = i ? '10px' : '0';
    });
    announce(label);
  }

  async function run(req: Req) {
    lastReq = req;
    showLoading(req.mode === 'bigger' ? 'Finding a bigger hint…' : 'Thinking…');
    const res = await h.request(req);
    if (res.ok) showHint(res.hint);
    else showError(res.error);
  }

  // ---- 4. Hint ----
  function showHint(hint: HintResponse) {
    current = hint;
    let selected: string | null = null;

    const textarea = el('textarea', {
      attrs: { id: 'clippy-reply', maxlength: '400', placeholder: 'Your thinking so far…' },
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
      'send',
      true,
    );
    sendReply.disabled = true;
    textarea.addEventListener('input', () => (sendReply.disabled = !textarea.value.trim()));
    const replyBox = el('div', { class: 'reply', attrs: { hidden: '', id: 'clippy-reply-box' } }, [
      el('label', { class: 'sr', text: 'Your answer', attrs: { for: 'clippy-reply' } }),
      textarea,
      el('div', { class: 'actions end' }, [sendReply]),
    ]);

    const chips = hint.questions.map((q) => {
      const chip = el('button', {
        class: 'chip q',
        text: q,
        attrs: { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'clippy-reply-box' },
      });
      chip.addEventListener('click', () => {
        selected = q;
        chips.forEach((c) => c.setAttribute('aria-expanded', String(c === chip)));
        chip.after(replyBox);
        replyBox.hidden = false;
        textarea.focus();
      });
      return chip;
    });

    const steps = hint.steps.map((s, i) => {
      const box = el('input', {
        attrs: { type: 'checkbox', 'aria-label': `Mark step ${i + 1} done` },
      });
      const li = el('li', {}, [el('span', { class: 'step', text: s }), box]);
      box.addEventListener('change', () => li.classList.toggle('done', box.checked));
      return li;
    });

    show(
      frame({
        title: "Here's a nudge",
        sub: 'Answer a question for a sharper hint, or work through the steps.',
        step: 3,
        mini: 'Hint ready',
        onClose: close,
        body: [
          el('div', {}, [
            el('p', { class: 'label' }, [icon('help', 14), document.createTextNode('Think about')]),
            el(
              'div',
              { class: 'qs', attrs: { role: 'group', 'aria-label': 'Questions to think about' } },
              chips,
            ),
          ]),
          el('div', {}, [
            el('p', { class: 'label' }, [icon('check', 14), document.createTextNode('Try next')]),
            el('ol', { class: 'steps' }, steps),
          ]),
        ],
        footer: el('div', { class: 'actions' }, [
          btn(
            'Bigger hint',
            () => {
              h.onFeedback('biggerHint');
              void run({ mode: 'bigger', contextText, previous: hint });
            },
            'primary',
            'bulb',
          ),
          btn('Not helpful', () => {
            h.onFeedback('notHelpful');
            close();
          }),
          el('span', { class: 'grow' }),
          btn(
            "Don't ask again on this site",
            () => {
              h.onFeedback('neverThisSite');
              close();
            },
            'quiet',
          ),
        ]),
      }),
      '.chip',
    );
    announce(`Hint ready: ${hint.questions.length} questions and ${hint.steps.length} steps.`);
  }

  // ---- 5. Error ----
  function showError(code: string) {
    const copy = ERROR_COPY[code] ?? FALLBACK_ERROR;
    const node = frame({
      title: copy.title,
      sub: copy.body,
      tone: 'danger',
      badge: icon(
        code === 'not_configured'
          ? 'plug'
          : code === 'rate_limited' || code === 'cooldown'
            ? 'clock'
            : 'refresh',
        20,
      ),
      mini: copy.title,
      onClose: close,
      body: [],
      footer: el(
        'div',
        { class: 'actions end' },
        [
          btn('Close', close),
          copy.retry && lastReq
            ? btn('Try again', () => lastReq && void run(lastReq), 'primary', 'refresh')
            : null,
        ].filter(Boolean) as Node[],
      ),
    });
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
