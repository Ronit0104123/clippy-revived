// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

const ask = () => document.dispatchEvent(new CustomEvent('clippy:read-code'));
const attr = () => document.documentElement.getAttribute('data-clippy-code');
const monaco = (m: unknown) => ((window as unknown as { monaco?: unknown }).monaco = m);

beforeAll(async () => {
  await import('./page-code.iife'); // registers its listener once
});
beforeEach(() => {
  document.body.innerHTML = '<div class="monaco-editor" id="code"></div><div id="other"></div>';
  document.documentElement.removeAttribute('data-clippy-code');
  monaco(undefined);
});

const editor = (id: string, text: string) => ({
  getDomNode: () => document.getElementById(id),
  getModel: () => ({ getValue: () => text }),
});

describe('page-code (runs in the page world)', () => {
  it('copies the whole model when asked', () => {
    monaco({ editor: { getEditors: () => [editor('code', 'a = 1\nb = 2')] } });
    ask();
    expect(attr()).toBe('a = 1\nb = 2');
  });

  it('picks the editor the extension is reading, not another one', () => {
    monaco({
      editor: { getEditors: () => [editor('other', 'not this'), editor('code', 'this one')] },
    });
    ask();
    expect(attr()).toBe('this one');
  });

  it('falls back to the first model, and gives nothing when there is no Monaco', () => {
    monaco({ editor: { getModels: () => [{ getValue: () => 'from models' }] } });
    ask();
    expect(attr()).toBe('from models');
    monaco(undefined);
    ask();
    expect(attr()).toBeNull();
  });

  it('clears a stale answer, caps its size, and survives a broken page', () => {
    document.documentElement.setAttribute('data-clippy-code', 'old');
    monaco({
      editor: {
        getEditors: () => {
          throw new Error('page bug');
        },
      },
    });
    expect(() => ask()).not.toThrow();
    expect(attr()).toBeNull();
    monaco({ editor: { getEditors: () => [editor('code', 'x'.repeat(300_000))] } });
    ask();
    expect(attr()).toHaveLength(200_000);
  });
});
