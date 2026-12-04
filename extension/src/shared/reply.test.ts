import { describe, expect, it } from 'vitest';
import { splitReply } from './reply';

describe('splitReply', () => {
  it('leaves plain prose as one piece', () => {
    expect(splitReply('Look at line 3.')).toEqual([{ kind: 'text', text: 'Look at line 3.' }]);
  });

  it('pulls the pseudocode block out, with the prose around it', () => {
    const r = 'Here is the idea.\n```\nfor each element:\n  remember it\n```\nTry that.';
    expect(splitReply(r)).toEqual([
      { kind: 'text', text: 'Here is the idea.' },
      { kind: 'pseudocode', text: 'for each element:\n  remember it' },
      { kind: 'text', text: 'Try that.' },
    ]);
  });

  it('ignores a language tag after the opening fence, and an empty block', () => {
    expect(splitReply('```text\nstep 1\n```')).toEqual([{ kind: 'pseudocode', text: 'step 1' }]);
    expect(splitReply('a ```\n``` b')).toEqual([
      { kind: 'text', text: 'a' },
      { kind: 'text', text: 'b' },
    ]);
  });

  it('shows a fence with no end as ordinary text', () => {
    expect(splitReply('x\n```\ny')).toEqual([{ kind: 'text', text: 'x\n```\ny' }]);
  });
});
