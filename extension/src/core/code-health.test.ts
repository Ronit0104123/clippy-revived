import { describe, expect, it } from 'vitest';
import { createCodeTracker, findCodeIssue, looksRandom } from './code-health';
import type { Signal } from './signals';

const lines = (s: string) => s.split('\n').map((text, i) => ({ n: i + 1, text }));
const issue = (s: string, lang: string | null = 'python') => findCodeIssue(lines(s), lang);

// Real code: none of it, finished or half typed, may ever look like mashed keys.
const REAL: Array<[string, string]> = [
  [
    'python',
    `class Solution:
    def maxProduct(self, nums: list[int]) -> int:
        """
        Kadane, but track the minimum too.
        """
        best = curMax = curMin = nums[0]  # don't reset
        for num in nums[1:]:
            candidates = (num, curMax * num, curMin * num)
            curMax, curMin = max(candidates), min(candidates)
            best = max(best, curMax)
        return best`,
  ],
  [
    'python3',
    `class Solution:
    def lengthOfLongestSubstring(self, s: str) -> int:
        lastSeen = defaultdict(lambda: -1)
        left = ans = 0
        for right, ch in enumerate(s.rstrip()):
            left = max(left, lastSeen[ch] + 1)
            lastSeen[ch] = right
            ans = max(
                ans,
                right - left + 1
            )
        return ans if s else 0`,
  ],
  [
    'javascript',
    `/**
 * @param {number[]} nums
 */
var twoSum = function(nums, target) {
    const prevMap = new Map();
    for (let i = 0; i < nums.length; i++) {
        const diff = target - nums[i];
        if (prevMap.has(diff)) return [prevMap.get(diff), i];
        prevMap.set(nums[i], i);
    }
    return [];
};`,
  ],
  [
    'cpp',
    `class Solution {
public:
    ListNode* reverseList(ListNode* head) {
        ListNode* prev = nullptr;
        unsigned long long cnt;
        while (head) {
            ListNode* nxt = head->next;
            head->next = prev;
            prev = head; head = nxt;
        }
        char c = '(';
        return prev;
    }
};`,
  ],
  [
    'java',
    `class Solution {
    public int[] productExceptSelf(int[] nums) {
        int n = nums.length;
        int[] res = new int[n];
        StringBuilder strBldr;
        Arrays.fill(res, 1);
        for (int i = 1; i < n; i++) { res[i] = res[i - 1] * nums[i - 1]; }
        return res;
    }
}`,
  ],
];

describe('code health: real code stays quiet', () => {
  it.each(REAL)('finished %s', (lang, code) => {
    expect(issue(code, lang)).toBeNull();
  });

  it.each(REAL)('%s at every keystroke is never gibberish or broken', (lang, code) => {
    for (let i = 0; i <= code.length; i++) {
      const found = issue(code.slice(0, i), lang);
      expect([null, 'nonsense'], code.slice(Math.max(0, i - 30), i)).toContain(found);
    }
  });

  it('starter templates and comments are fine', () => {
    expect(issue('class Solution:\n    def f(self, nums: List[int]) -> int:\n        ')).toBeNull();
    expect(issue('x = 1\n# asdfgh qwerty zxcvbn i have no idea\ny = x')).toBeNull();
    expect(issue("x = 'asdfghjkl'\nprint(x)")).toBeNull();
  });

  it('C library names are not random', () => {
    expect(
      issue('char* f(char* a) {\n  strncpy(a, b, 3);\n  return strrchr(a, c);\n}', 'c'),
    ).toBeNull();
  });
});

describe('code health: off track', () => {
  const py = (body: string) =>
    `class Solution:\n    def maxProduct(self, nums: list[int]) -> int:\n        ${body}`;

  it.each([
    'xzxazxXXxXcvevvdvvwv',
    'asdfasdf',
    'sdkjfhskjdfh',
    'hjkdsf qweoiru zxmncb',
    'asdfgh = qwertyzxcv',
    'aaaaaaaaaa',
  ])('%s is gibberish', (body) => {
    expect(issue(py(body))).toBe('gibberish');
  });

  it('gibberish is found even when the language is unknown', () => {
    expect(issue(py('xzxazxXXxXcvevvdvvwv'), null)).toBe('gibberish');
  });

  it('plain words are nonsense', () => {
    expect(issue(py('please help me'))).toBe('nonsense');
    expect(issue(py('hello'))).toBe('nonsense');
  });

  it('a closing bracket that matches nothing is broken, an open one is not', () => {
    expect(issue(py('x = max(nums]'))).toBe('broken');
    expect(issue(py('x = max(nums))'))).toBe('broken');
    expect(issue(py('x = max(nums'))).toBeNull();
  });

  it('does not judge brackets when the top of the file is off screen', () => {
    const below = [{ n: 40, text: '    )' }];
    expect(findCodeIssue(below, 'python')).toBeNull();
  });

  it('looksRandom leaves ordinary names alone', () => {
    for (const w of [
      'rstrip',
      'lengths',
      'curMax',
      'strBldr',
      'prevMap',
      'maxlength',
      'nextPtr',
      'nxt_ptr',
    ])
      expect(looksRandom(w), w).toBe(false);
  });
});

describe('code tracker', () => {
  const off = (s: Signal[]) => s.find((x) => x.kind === 'offTrack');
  const step = (t: ReturnType<typeof createCodeTracker>, code: string, now: number, o = {}) =>
    t.update({
      lines: lines(code),
      language: 'python',
      now,
      lastEdit: now,
      active: true,
      ...o,
    });

  it('counts how long the code has been wrong and resets when it is fixed', () => {
    const t = createCodeTracker();
    step(t, 'asdfasdf', 0);
    step(t, 'asdfasdfq', 2000);
    expect(off(step(t, 'asdfasdfqw', 4000))).toMatchObject({ issue: 'gibberish', ms: 4000 });
    expect(off(step(t, 'x = 1', 6000))).toMatchObject({ issue: null, ms: 0 });
  });

  it('time spent on a weaker issue does not count towards gibberish', () => {
    const t = createCodeTracker();
    for (let now = 0; now <= 40_000; now += 2000) step(t, 'hello', now);
    expect(off(step(t, 'asdfasdf', 42_000))).toMatchObject({ issue: 'gibberish', ms: 0 });
  });

  it('does not count while the user is away, and clamps sleep', () => {
    const t = createCodeTracker();
    step(t, 'asdfasdf', 0);
    expect(off(step(t, 'asdfasdf', 3_600_000))).toMatchObject({ ms: 5000 });
    expect(off(step(t, 'asdfasdf', 3_602_000, { active: false }))).toMatchObject({ ms: 0 });
  });

  it('sees a wipe even when they start typing again at once, under long starter code', () => {
    const start = `class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n`;
    const mine = `        for i in range(len(nums)):\n            for j in range(len(nums)):\n                if nums[i] + nums[j] == target:\n                    return [i, j]\n        return []`;
    const t = createCodeTracker();
    let now = 0;
    const look = (code: string, typed = true) => {
      now += 2000;
      const lastEdit = typed ? now : now - 60_000;
      return t
        .update({
          lines: lines(code),
          language: 'python',
          now,
          lastEdit: now === 2000 ? 0 : lastEdit,
          active: true,
        })
        .filter((s) => s.kind === 'rewrite').length;
    };
    expect(look(start)).toBe(0);
    for (let round = 0; round < 3; round++) {
      // The empty editor is never seen: the next look already shows a retyped first line.
      expect(look(start + mine.slice(0, 60))).toBe(round ? 1 : 0);
      expect(look(start + mine)).toBe(0);
      expect(look(start + mine, false)).toBe(0);
    }
  });

  it('small edits and tidying up are not a wipe', () => {
    const t = createCodeTracker();
    const body = Array.from({ length: 10 }, (_, i) => `        value${i} = nums[${i}] + 1`);
    let now = 0;
    const look = (code: string[]) => {
      now += 2000;
      return t
        .update({
          lines: lines(code.join('\n')),
          language: 'python',
          now,
          lastEdit: now,
          active: true,
        })
        .filter((s) => s.kind === 'rewrite').length;
    };
    expect(look(body)).toBe(0);
    expect(look(body.slice(0, 7))).toBe(0);
    expect(look(body.slice(0, 6))).toBe(0);
  });

  it('reports wiping most of the code, only when the user did it', () => {
    const long = Array.from({ length: 10 }, (_, i) => `value${i} = compute(${i})`).join('\n');
    const rewrote = (o: object, lang = 'python') => {
      const t = createCodeTracker();
      step(t, long, 0);
      step(t, long, 2000);
      return step(t, 'x = 1', 4000, { language: lang, ...o }).some((s) => s.kind === 'rewrite');
    };
    expect(rewrote({})).toBe(true);
    expect(rewrote({ lastEdit: -60_000 })).toBe(false); // the page changed, not the user
    expect(rewrote({}, 'java')).toBe(false); // switched language
  });
});
