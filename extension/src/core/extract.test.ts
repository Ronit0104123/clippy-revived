// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildVideoContext, extractContext, fmtClock } from './extract';

const visible = (el: Element) => !el.closest('[data-offscreen]');

function page(html: string, title = 'Two Sum'): Document {
  const doc = document.implementation.createHTMLDocument(title);
  doc.body.innerHTML = html; // test fixture only — production code never does this
  return doc;
}

describe('extractContext', () => {
  it('includes visible text and the title', () => {
    const r = extractContext(page('<h1>Two Sum</h1><p>Return indices.</p>'), 'article', {
      isVisible: visible,
    });
    expect(r.text).toContain('Title: Two Sum');
    expect(r.text).toContain('Return indices.');
  });

  it('never reads form field values', () => {
    const doc = page(`
      <form>
        <input type="password" value="hunter2">
        <input type="email" value="me@x.com">
        <input type="tel" value="5551234">
        <input name="cc-number" autocomplete="cc-number" value="4111111111111111">
        <input type="text" value="my address">
        <textarea>private note</textarea>
        <select><option selected>Secret option</option></select>
      </form>`);
    const r = extractContext(doc, 'generic', { isVisible: visible });
    for (const s of ['hunter2', 'me@x.com', '5551234', '4111', 'my address', 'private note'])
      expect(r.text).not.toContain(s);
  });

  it('skips scripts, styles, hidden and aria-hidden content, and our own widget', () => {
    const doc = page(`
      <script>var token = "abc"</script><style>.x{}</style>
      <p data-offscreen>far away</p>
      <div aria-hidden="true">decorative</div>
      <div data-clippy>Looks tricky</div>
      <p>keep me</p>`);
    const r = extractContext(doc, 'generic', { isVisible: visible });
    expect(r.text).toContain('keep me');
    for (const s of ['token', '.x{}', 'far away', 'decorative', 'Looks tricky'])
      expect(r.text).not.toContain(s);
  });

  it('includes the code editor contents on coding pages', () => {
    const doc = page(
      `<p>Problem</p><div data-clippy-editor><textarea>function f() { return 1; }</textarea></div>`,
    );
    const r = extractContext(doc, 'coding', { isVisible: visible });
    expect(r.text).toContain('Code:\nfunction f() { return 1; }');
  });

  it('reads Monaco lines in visual order', () => {
    const doc = page(`
      <div class="monaco-editor"><div class="view-lines">
        <div class="view-line" style="top:19px">  return x;</div>
        <div class="view-line" style="top:0px">function f(x) {</div>
      </div></div>`);
    const r = extractContext(doc, 'coding', { isVisible: visible });
    expect(r.text).toContain('function f(x) {\n  return x;');
  });

  it('does not read the editor if it is a sensitive field', () => {
    const doc = page(`<div data-clippy-editor><input type="password" value="pw"></div>`);
    expect(extractContext(doc, 'coding', { isVisible: visible }).text).not.toContain('pw');
  });

  it('redacts sensitive patterns in page text and code', () => {
    const doc = page(
      `<p>Contact jane@corp.com</p><div data-clippy-editor><textarea>key = "sk-abcdefghijklmnopqrstuvwxyz"</textarea></div>`,
    );
    const r = extractContext(doc, 'coding', { isVisible: visible });
    expect(r.text).toContain('[email]');
    expect(r.text).toContain('[secret]');
    expect(r.redactions).toBe(2);
  });

  it('truncates to the cap', () => {
    const doc = page(`<p>${'word '.repeat(2000)}</p>`);
    const r = extractContext(doc, 'article', { isVisible: visible, maxChars: 500 });
    expect(r.text.length).toBeLessThanOrEqual(500);
    expect(r.truncated).toBe(true);
  });

  it('collapses whitespace and drops duplicate lines', () => {
    const doc = page(`<p>a   b</p><p>a b</p><p>c</p>`);
    const r = extractContext(doc, 'generic', { isVisible: visible });
    expect(r.text).toBe('Title: Two Sum\na b\nc');
  });
});

describe('extractContext: inline elements', () => {
  it('does not add spaces around inline code', () => {
    const doc = document.implementation.createHTMLDocument('');
    doc.body.innerHTML = '<p>return <code>target</code>.</p>';
    expect(extractContext(doc, 'article', { isVisible: () => true }).text).toBe('return target.');
  });
});

describe('buildVideoContext', () => {
  const base = {
    title: 'Dynamic Programming   explained',
    channel: 'CS Channel',
    description: 'Links: contact me at me@x.com',
    segment: { start: 125, end: 150 },
    captions: [
      { t: 10, text: 'intro stuff' },
      { t: 118, text: 'the recurrence is' },
      { t: 130, text: 'f(n) = f(n-1) + f(n-2)' },
      { t: 131, text: 'f(n) = f(n-1) + f(n-2)' },
      { t: 300, text: 'later section' },
    ],
  };

  it('sends title, channel, the re-watched range and captions from that part only', () => {
    const r = buildVideoContext(base);
    expect(r.text).toBe(
      [
        'Title: Dynamic Programming explained',
        'Channel: CS Channel',
        'Keeps re-watching: 2:05–2:30',
        'Captions from that part:',
        '[1:58] the recurrence is',
        '[2:10] f(n) = f(n-1) + f(n-2)',
        'Description: Links: contact me at [email]',
      ].join('\n'),
    );
    expect(r.redactions).toBe(1);
  });

  it('says when captions are off', () => {
    expect(buildVideoContext({ ...base, captions: [] }).text).toContain('captions were off');
  });

  it('formats hours', () => {
    expect(fmtClock(3725)).toBe('1:02:05');
  });
});
