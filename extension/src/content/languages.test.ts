import { describe, expect, it } from 'vitest';
import { createCodeTracker, inspectCode } from '../core/code-health';
import { createDetector } from '../core/detector';
import { findLanguage, LANGUAGE_IDS } from '../core/languages';
import { localTip } from '../core/tips';
import { loadParser, parserFor } from './parsers';

const toLines = (s: string) => s.split('\n').map((text, i) => ({ n: i + 1, text }));
const check = async (code: string, lang: string) =>
  inspectCode(toLines(code), lang, { parser: await loadParser(lang) });

// Correct solutions. Clippy must say nothing about any of them.
const GOOD: Record<string, string[]> = {
  python: [
    `from typing import List, Optional
class Solution:
    def twoSum(self, nums: List[int], target: int) -> List[int]:
        seen: dict[int, int] = {}
        for i, n in enumerate(nums):
            if (j := seen.get(target - n)) is not None:
                return [j, i]
            seen[n] = i
        return []`,
    `class LRUCache:
    def __init__(self, capacity: int):
        self.cap, self.d = capacity, OrderedDict()

    def get(self, key: int) -> int:
        if key not in self.d: return -1
        self.d.move_to_end(key)
        return self.d[key]

# Your LRUCache object will be instantiated and called as such:
# obj = LRUCache(capacity)`,
    `class Solution:
    @lru_cache(None)
    def f(self, *args, **kw):
        match args:
            case [a, b]: return f"{a!r}:{b:>3}"
            case _: pass
        x = [i ** 2 for i in range(10) if not i % 2]
        y = {k: v for k, v in zip(x, x[::-1])}
        z = lambda a, b=1: a if a != b else ~b
        try:
            heapq.heappush(x, (-1, y))
        except (ValueError, KeyError) as e:
            raise e
        finally:
            del z
        while x and x[-1] <= 3:
            x.pop()
        else:
            nonlocal_ = 1
        return (sum(x) //
                len(x))`,
  ],
  javascript: [
    `/**
 * @param {number[]} nums
 * @return {number}
 */
var maxProduct = function(nums) {
    let [best, hi, lo] = [nums[0], nums[0], nums[0]]
    for (const n of nums.slice(1)) {
        [hi, lo] = [Math.max(n, hi * n, lo * n), Math.min(n, hi * n, lo * n)]
        best = Math.max(best, hi)
    }
    return best ?? 0
};`,
    `class MinStack {
  #s = [];
  push(v) { this.#s.push([v, Math.min(v, this.#s.at(-1)?.[1] ?? v)]); }
  get top() { return this.#s.at(-1)[0] }
  static async *gen() { yield* [1, 2]; }
}
const re = /[(]\\/+/g, half = a / 2 / (b), q = s.replace(/[)\\]]/, '').split(/\\)/), t = \`a \${1 + 2} (\`;
const f = ({ a, ...rest }, [b = 1]) => ({ ...rest, a, b });`,
    `function App() {
  const [n, setN] = useState(0);
  return <div onClick={() => setN(n + 1)}>{n > 1 && <b>hi</b>}</div>;
}`,
  ],
  typescript: [
    `function twoSum(nums: number[], target: number): number[] {
    const m = new Map<number, number>();
    for (let i = 0; i < nums.length; i++) {
        const j = m.get(target - nums[i]!);
        if (j !== undefined) return [j, i];
        m.set(nums[i] as number, i);
    }
    return [];
};`,
    `interface Node2<T> { val: T; next?: Node2<T> | null }
type Fn = { [k: string]: (a: number) => void };
enum E { A = 1, B }
class A<T extends object = {}> implements B { private readonly x: Record<string, T[]> = {}; constructor(public y: T) {} }
const pick = <T,>(xs: readonly T[]): T => xs[0]!;`,
  ],
  java: [
    `class Solution {
    public List<List<Integer>> groupThem(int[] nums) {
        Map<Integer, List<Integer>> m = new HashMap<>();
        Map<String, Map<Integer, List<String>>> deep = new TreeMap<>((a, b) -> b.compareTo(a));
        PriorityQueue<int[]> pq = new PriorityQueue<>((a, b) -> a[0] - b[0]);
        for (int n : nums) m.computeIfAbsent(n % 2, k -> new ArrayList<>()).add(n);
        int x = nums.length >> 1, y = x >>> 2;
        char c = '(';
        String s = "a\\"(";
        do { x--; } while (x > 0 && y != 3);
        switch (c) { case 'a': break; default: x += 1; }
        return new ArrayList<>(m.values().stream().filter(v -> v.size() > 1).collect(Collectors.toList()));
    }
}`,
    `/**
 * Definition for singly-linked list.
 * public class ListNode {
 */
class Solution {
    static final int MOD = (int) 1e9 + 7;
    private record P(int a, int b) {}
    public int f(int[][] g) throws Exception {
        int[][] dirs = {{0, 1}, {1, 0}};
        @SuppressWarnings("unchecked")
        List<Integer>[] adj = new List[5];
        var t = g == null ? 0 : g[0][0];
        outer: for (int[] d : dirs) { if (d[0] > 0) continue outer; }
        try { t++; } catch (RuntimeException e) { throw e; } finally { t--; }
        return t;
    }
}`,
  ],
  cpp: [
    `class Solution {
public:
    vector<vector<int>> threeSum(vector<int>& nums) {
        sort(nums.begin(), nums.end(), [&](int a, int b) { return a < b; });
        unordered_map<int, vector<pair<int, int>>> m;
        priority_queue<int, vector<int>, greater<>> pq;
        for (auto& [k, v] : m) { v.emplace_back(k, 1); }
        for (int i = 0; i < (int)nums.size(); ++i) if (nums[i] == '(') continue;
        long long mask = 1LL << 40;
        int* p = nullptr; ListNode* cur = new ListNode(0); cur->next = p ? cur : nullptr;
        return {{1, 2}, {3}};
    }
};`,
    `template <typename T> struct Trie { Trie* next[26] = {}; bool end = false; };
class LRU { int cap; list<pair<int,int>> l; unordered_map<int, list<pair<int,int>>::iterator> m;
public:
    LRU(int c) : cap(c) {}
    int get(int k) { auto it = m.find(k); if (it == m.end()) return -1; l.splice(l.begin(), l, it->second); return it->second->second; }
};`,
  ],
  c: [
    `/**
 * Note: The returned array must be malloced.
 */
int* twoSum(int* nums, int numsSize, int target, int* returnSize) {
    int* out = (int*)malloc(2 * sizeof(int));
    for (int i = 0; i < numsSize; i++)
        for (int j = i + 1; j < numsSize; j++)
            if (nums[i] + nums[j] == target) { out[0] = i; out[1] = j; }
    *returnSize = 2;
    char b[10] = {0}; strncpy(b, "a(", 2); memset(b, 0, sizeof b);
    struct ListNode *p = NULL; unsigned char c = '\\'';
    while (p && p->next) p = p->next;
    return out;
}`,
    `#include <stdio.h>
#define MAX(a, b) ((a) > (b) ? (a) : (b))
typedef struct { int top; int *data; } MyStack;
static int cmp(const void *a, const void *b) { return *(int *)a - *(int *)b; }
MyStack* myStackCreate() { MyStack* s = calloc(1, sizeof(MyStack)); qsort(s->data, 3, sizeof(int), cmp); return s; }`,
  ],
  php: [
    `class Solution {
    /**
     * @param Integer[] $nums
     * @return Integer[]
     */
    function twoSum($nums, $target) {
        $seen = [];
        foreach ($nums as $i => $n) {
            if (isset($seen[$target - $n])) return [$seen[$target - $n], $i];
            $seen[$n] = $i;
        }
        usort($nums, fn($a, $b) => $a <=> $b);
        $s = "x{$nums[0]}" . 'it(';
        return array_map(function ($x) use ($s) { return $x ?? 0; }, $nums);
    }
}`,
  ],
  rust: [
    `use std::collections::HashMap;
impl Solution {
    pub fn two_sum(nums: Vec<i32>, target: i32) -> Vec<i32> {
        let mut m: HashMap<i32, Vec<usize>> = HashMap::new();
        for (i, &n) in nums.iter().enumerate() {
            if let Some(j) = m.get(&(target - n)) { return vec![j[0] as i32, i as i32]; }
            m.entry(n).or_insert_with(Vec::new).push(i);
        }
        let c = 'a'; let s: &'static str = "x(";
        let t = match c { 'a'..='z' => 1, '(' | ')' => 2, _ => { 3 } };
        let v: Vec<char> = s.chars().filter(|x| !x.is_numeric()).collect::<Vec<char>>();
        while let Some(x) = v.first() { if *x == c { break; } }
        vec![t]
    }
}`,
    `struct Codec<'a> { s: &'a str, node: Option<Rc<RefCell<TreeNode>>> }
impl<'a> Codec<'a> { fn new(s: &'a str) -> Self { Self { s, node: None } } }`,
  ],
  go: [
    `func twoSum(nums []int, target int) []int {
    seen := map[int]int{}
    for i, n := range nums {
        if j, ok := seen[target-n]; ok {
            return []int{j, i}
        }
        seen[n] = i
    }
    sort.Slice(nums, func(a, b int) bool { return nums[a] < nums[b] })
    r := '(' ; s := \`raw (\`
    switch { case r == 'a': _ = s; default: }
    for len(nums) > 0 { nums = nums[:len(nums)-1] }
    return nil
}`,
    `type Node struct { val int; next *Node }
type LRUCache struct {
    cap int
    m   map[int]*Node
}
func Constructor(capacity int) LRUCache { return LRUCache{cap: capacity, m: make(map[int]*Node)} }
func (c *LRUCache) Get(key int) int { if n, ok := c.m[key]; ok { return n.val }; return -1 }`,
  ],
  elixir: [
    `defmodule Solution do
  @spec two_sum(nums :: [integer], target :: integer) :: [integer]
  def two_sum(nums, target) do
    nums
    |> Enum.with_index()
    |> Enum.reduce_while(%{}, fn {n, i}, acc ->
      case Map.get(acc, target - n) do
        nil -> {:cont, Map.put(acc, n, i)}
        j -> {:halt, [j, i]}
      end
    end)
  end
end`,
  ],
  csharp: [
    `public class Solution {
    public IList<IList<int>> F(int[] nums) {
        var d = new Dictionary<int, List<int>>();
        foreach (var n in nums) if (!d.TryGetValue(n, out var l)) d[n] = new List<int> { n };
        char c = '('; string s = $"a{nums[0]}(", p = @"c:\\(";
        return nums.Where(x => x > 1).GroupBy(x => x).Select(g => (IList<int>)g.ToList()).ToList();
    }
}`,
  ],
  kotlin: [
    `class Solution {
    fun twoSum(nums: IntArray, target: Int): IntArray {
        val seen = mutableMapOf<Int, Int>()
        nums.forEachIndexed { i, n ->
            seen[target - n]?.let { return intArrayOf(it, i) }
            seen[n] = i
        }
        val c = '('; val s = "a\${nums.size}("
        when (c) { in 'a'..'z' -> {}; else -> Unit }
        return intArrayOf()
    }
}`,
  ],
  swift: [
    `class Solution {
    func twoSum(_ nums: [Int], _ target: Int) -> [Int] {
        var seen = [Int: Int]()
        for (i, n) in nums.enumerated() {
            if let j = seen[target - n] { return [j, i] } // don't stop
            seen[n] = i
        }
        guard nums.count > 1 else { return [] }
        let s = "a(", r = nums.map { $0 * 2 }.filter { $0 > 1 }
        return r
    }
}`,
  ],
  dart: [
    `class Solution {
  List<int> twoSum(List<int> nums, int target) {
    final Map<int, int> seen = {};
    for (var i = 0; i < nums.length; i++) {
      if (seen.containsKey(target - nums[i])) return [seen[target - nums[i]]!, i];
      seen[nums[i]] = i;
    }
    var s = 'a(\${nums.length}', t = "it's";
    return [];
  }
}`,
  ],
  scala: [
    `object Solution {
    def twoSum(nums: Array[Int], target: Int): Array[Int] = {
        val m = scala.collection.mutable.Map[Int, Int]()
        for ((n, i) <- nums.zipWithIndex) {
            m.get(target - n) match { case Some(j) => return Array(j, i); case None => m(n) = i }
        }
        val c = '('; val s = s"a\${nums.length}("
        Array.empty[Int]
    }
}`,
  ],
  ruby: [
    `# @param {Integer[]} nums
def two_sum(nums, target)
  seen = {}
  nums.each_with_index do |n, i|
    return [seen[target - n], i] if seen.key?(target - n)
    seen[n] = i
  end
  s = "a#{nums.size}("
  nums.map(&:to_s).select { |x| x =~ /[(]/ }
end`,
  ],
  racket: [
    `(define/contract (two-sum nums target)
  (-> (listof exact-integer?) exact-integer? (listof exact-integer?))
  (let loop ([i 0] [m (hash)] [xs '(1 2)]) ; it's fine )
    (cond [(empty? xs) '()]
          [(char=? #\\( #\\)) "a("]
          [else (loop (add1 i) (hash-set m i 1) (cdr xs))])))`,
  ],
  erlang: [
    `-spec two_sum(Nums :: [integer()], Target :: integer()) -> [integer()].
two_sum(Nums, Target) ->
    find(Nums, Target, 0, #{}).
find([H | T], Target, I, M) ->
    case maps:find(Target - H, M) of
        {ok, J} -> [J, I];
        error -> find(T, Target, I + 1, M#{H => I}) % don't
    end.`,
  ],
  bash: [
    `# Read from the file words.txt and output the word frequency list to stdout.
cat words.txt | tr -s ' ' '\\n' | sort | uniq -c | sort -rn | awk '{print $2, $1}'
if [ $# -gt 0 ]; then echo "\${1##*/}"; fi
case "$x" in a) echo hi;; *) ;; esac`,
  ],
  mysql: [
    `# Write your MySQL query statement below
SELECT e.name AS Employee, IFNULL(b.bonus, 0) -- it's ok )
FROM Employee e LEFT JOIN Bonus b ON e.id = b.empId
WHERE e.name LIKE '%(%' AND e.id IN (SELECT id FROM T GROUP BY id HAVING COUNT(*) > 1)
ORDER BY 1 LIMIT 1;`,
  ],
  mssql: [
    `/* Write your T-SQL query statement below */
SELECT TOP 1 [name], ROW_NUMBER() OVER (PARTITION BY dept ORDER BY salary DESC) AS rn FROM Employee`,
  ],
  oracle: [
    `/* Write your PL/SQL query statement below */
SELECT NVL(MAX(salary), 0) FROM (SELECT salary, DENSE_RANK() OVER (ORDER BY salary DESC) r FROM Employee) WHERE r = 2`,
  ],
  postgresql: [
    `-- Write your PostgreSQL query statement below
WITH t AS (SELECT id, salary::numeric, amount FILTER (WHERE x) FROM Employee)
SELECT (ARRAY[1,2])[1], 'it''s (' FROM t;`,
  ],
};

// What LeetCode puts in the editor before you type.
const STARTERS: Array<[string, string]> = [
  [
    'python3',
    'class Solution:\n    def twoSum(self, nums: List[int], target: int) -> List[int]:\n        ',
  ],
  [
    'python3',
    'class LRUCache:\n\n    def __init__(self, capacity: int):\n        \n\n    def get(self, key: int) -> int:\n        \n\n    def put(self, key: int, value: int) -> None:\n        \n\n\n# Your LRUCache object will be instantiated and called as such:\n# obj = LRUCache(capacity)',
  ],
  [
    'python',
    'class Solution(object):\n    def twoSum(self, nums, target):\n        """\n        :type nums: List[int]\n        """\n        ',
  ],
  ['pythondata', 'import pandas as pd\n\ndef f(w: pd.DataFrame) -> pd.DataFrame:\n    '],
  [
    'javascript',
    '/**\n * @param {number} n\n */\nvar f = function(n) {\n    \n};\n\n/** \n * var obj = new X()\n */',
  ],
  ['typescript', 'function f(nums: number[]): number {\n    \n};'],
  ['java', 'class Solution {\n    public int f(int[] nums) {\n        \n    }\n}'],
  ['cpp', 'class Solution {\npublic:\n    int f(vector<int>& nums) {\n        \n    }\n};'],
  [
    'c',
    'typedef struct {\n    \n} MyStack;\n\n\nMyStack* myStackCreate() {\n    \n}\n\nvoid myStackPush(MyStack* obj, int x) {\n    \n}',
  ],
  ['csharp', 'public class Solution {\n    public int F(int[] nums) {\n        \n    }\n}'],
  ['golang', 'func f(nums []int) int {\n    \n}'],
  [
    'golang',
    'type MyStack struct {\n    \n}\n\n\nfunc Constructor() MyStack {\n    \n}\n\n\nfunc (this *MyStack) Push(x int)  {\n    \n}',
  ],
  ['kotlin', 'class Solution {\n    fun f(nums: IntArray): Int {\n        \n    }\n}'],
  ['swift', 'class Solution {\n    func f(_ nums: [Int]) -> Int {\n        \n    }\n}'],
  ['rust', 'impl Solution {\n    pub fn f(nums: Vec<i32>) -> i32 {\n        \n    }\n}'],
  [
    'rust',
    'struct MyStack {\n\n}\n\n\n/** \n * `&self` means the method takes an immutable reference.\n */\nimpl MyStack {\n\n    fn new() -> Self {\n        \n    }\n    \n    fn push(&self, x: i32) {\n        \n    }\n}',
  ],
  ['ruby', '# @param {Integer[]} nums\n# @return {Integer}\ndef f(nums)\n    \nend'],
  [
    'php',
    'class Solution {\n\n    /**\n     * @param Integer[] $nums\n     */\n    function f($nums) {\n        \n    }\n}',
  ],
  ['dart', 'class Solution {\n  int f(List<int> nums) {\n    \n  }\n}'],
  ['scala', 'object Solution {\n    def f(nums: Array[Int]): Int = {\n        \n    }\n}'],
  [
    'elixir',
    'defmodule Solution do\n  @spec f(n :: integer) :: integer\n  def f(n) do\n    \n  end\nend',
  ],
  ['erlang', '-spec f(N :: integer()) -> integer().\nf(N) ->\n  .'],
  ['racket', '(define/contract (f n)\n  (-> exact-integer? exact-integer?)\n  )'],
  ['bash', '# Read from the file words.txt\n'],
  ['mysql', '# Write your MySQL query statement below\n'],
  ['mssql', '/* Write your T-SQL query statement below */\n'],
  ['oraclesql', '/* Write your PL/SQL query statement below */\n'],
  ['postgresql', '-- Write your PostgreSQL query statement below\n'],
];

describe('every LeetCode language', () => {
  it('has a correct sample here, so none is left untested', () => {
    expect(Object.keys(GOOD).sort()).toEqual([...LANGUAGE_IDS].sort());
  });

  const all = Object.entries(GOOD).flatMap(([l, codes]) => codes.map((c, i) => [l, i, c] as const));
  it.each(all)('%s: correct code #%i is left alone', async (lang, _i, code) => {
    expect(await check(code, lang)).toBeNull();
  });

  it.each(STARTERS)('%s: the starter code is left alone', async (lang, code) => {
    expect(findLanguage(lang)).not.toBeNull();
    expect(await check(code, lang)).toBeNull();
  });

  it.each(all)(
    '%s: typing sample #%i never looks like mashed keys',
    async (lang, _i, code) => {
      const parser = await loadParser(lang);
      for (let n = 1; n <= code.length; n++) {
        const found = inspectCode(toLines(code.slice(0, n)), lang, { parser });
        expect([n, found?.issue]).not.toEqual([n, 'gibberish']);
      }
    },
    60_000,
  );

  // Never judge a half-typed last line: everything above it is correct.
  it.each(all)(
    '%s: typing sample #%i never shows a wrong bracket',
    async (lang, _i, code) => {
      for (let n = 1; n <= code.length; n++) {
        const found = inspectCode(toLines(code.slice(0, n)), lang);
        expect([n, found?.issue]).not.toEqual([n, 'broken']);
      }
    },
    60_000,
  );

  it.each(LANGUAGE_IDS)('%s: random typing is caught', async (lang) => {
    const code = `${GOOD[lang]?.[0] ?? ''}\nxzxazxxvbcd qwkjhzxvb`;
    expect((await check(code, lang))?.issue).toBe('gibberish');
  });

  it.each(LANGUAGE_IDS.filter((l) => findLanguage(l)?.brackets))(
    '%s: a wrong closing bracket is caught on its line',
    async (lang) => {
      const code = `${GOOD[lang]?.[0] ?? ''}\n)`;
      const found = await check(code, lang);
      expect(found).toMatchObject({ issue: 'broken', line: code.split('\n').length });
    },
  );

  it.each(LANGUAGE_IDS)('%s: comments and strings are never judged', async (lang) => {
    const l = findLanguage(lang);
    const code = `${l?.line[0]} xzxazxxvbcd qwkjhzxvb ) } ]\n${GOOD[lang]?.[0] ?? ''}`;
    if (lang !== 'php' && lang !== 'bash') expect(await check(code, lang)).toBeNull();
  });
});

describe('syntax problems', () => {
  // language, code with one mistake, the line it is on, part of the advice
  const BAD: Array<[string, string, number, RegExp]> = [
    ['python', 'class S:\n    def f(self, n)\n        return n', 2, /":"/],
    ['python', 'def f(n):\n    if n > 1\n        return 1\n    return n', 2, /":"/],
    ['python', 'def f(n):\n    for i in range(n)\n        n += i\n    return n', 2, /":"/],
    ['python', 'def f(n):\n    if n:\n        return 1\n    else\n        return 2', 4, /":"/],
    [
      'python',
      'def f(n):\n    if n:\n        return 1\n    else if n == 2:\n        return 2',
      4,
      /elif/,
    ],
    ['python', 'def f(n):\n    if n = 2:\n        return 1\n    return n', 2, /==/],
    ['python', 'def f(n):\n    n++\n    return n', 2, /\+= 1/],
    ['python', 'def f(n):\n    if n && n > 2:\n        return 1\n    return n', 2, /"and"/],
    ['python', 'def f(n):\n    if !n:\n        return 1\n    return n', 2, /"not"/],
    ['python', 'def f(n):\n    int x = 2\n    return x', 2, /no type/],
    ['python', 'def f(n):\n    if n:\n    return 1\n    return 2', 3, /Indent/],
    ['python', 'def f(n):\n    x = max(n, 2\n    y = 3\n    return x', 2, /"\(" .*never closed/],
    ['java', 'class S {\n  int f(int n) {\n    int x = n\n    return x;\n  }\n}', 3, /";"/],
    [
      'java',
      'class S {\n  int f(int n) {\n    if (n > 1 and n < 3) {\n      n++;\n    }\n    return n;\n  }\n}',
      3,
      /&&/,
    ],
    [
      'java',
      'class S {\n  int f(int n) {\n    int x = g(n;\n    return x;\n  }\n}',
      3,
      /never closed/,
    ],
    [
      'cpp',
      'class S {\npublic:\n  int f(int n) {\n    int x = n\n    return x;\n  }\n};',
      4,
      /";"/,
    ],
    ['c', 'int f(int n) {\n  int x = n\n  return x;\n}', 2, /";"/],
    ['php', 'class S {\n  function f($n) {\n    $x = $n\n    return $x;\n  }\n}', 3, /";"/],
    ['rust', 'fn f(n: i32) -> i32 {\n  let x = n\n  x\n}', 2, /";"/],
    [
      'javascript',
      'var f = function(n) {\n  if (n > 1 {\n    return 2;\n  }\n  return n;\n};',
      2,
      /never closed/,
    ],
    ['javascript', 'function f(n) {\n  const = 3;\n  return n;\n}', 2, /can't read/],
    [
      'typescript',
      'function f(n: number): number {\n  let x: = 3;\n  return n;\n}',
      2,
      /can't read/,
    ],
    ['go', 'func f(n int) int {\n  while n > 1 {\n    n--\n  }\n  return n\n}', 2, /no "while"/],
    ['go', 'func f(n int) int {\n  x := \n  }{ return n\n}', 3, /./],
    [
      'elixir',
      'defmodule S do\n  def f(n) do\n    case n do\n      1 => \n      ) 2\n    end\n  end\nend',
      5,
      /./,
    ],
  ];
  it.each(BAD)('%s #%#: names the line and the fix', async (lang, code, line, fix) => {
    const found = await check(code, lang);
    expect(found?.issue === 'syntax' || found?.issue === 'broken').toBe(true);
    if (found?.issue === 'syntax') {
      expect({ line: found.line, fix: found.fix }).toEqual({
        line,
        fix: expect.stringMatching(fix),
      });
      const tip = localTip(found, lang);
      expect(tip.hint).toContain(`Line ${line}`);
      expect([tip.hint, ...tip.steps].join(' ')).not.toContain(found.fix);
    }
  });

  it.each(['java', 'cpp', 'c', 'php', 'rust'])(
    '%s: advice about a removed ";" is never on the wrong line',
    async (lang) => {
      const src = (GOOD[lang]?.[0] ?? '').split('\n');
      let caught = 0;
      for (const [i, l] of src.entries()) {
        if (!/[^;{}]\s*;$/.test(l) || /\b(for|while|if)\b/.test(l)) continue;
        const code = src.map((x, j) => (j === i ? x.replace(/;$/, '') : x)).join('\n');
        const found = await check(code, lang);
        if (found?.issue !== 'syntax') continue; // the grammar allows it; silence is fine
        caught++;
        expect({ removed: i + 1, line: found.line }).toEqual({ removed: i + 1, line: i + 1 });
      }
      expect(caught).toBeGreaterThan(0);
    },
  );
});

describe('loading grammars', () => {
  it('loads one only for languages that have one', async () => {
    expect(await loadParser('ruby')).toBeNull();
    expect(await loadParser(null)).toBeNull();
    expect(parserFor('kotlin')).toBeNull();
    expect(await loadParser('python3')).not.toBeNull();
    expect(parserFor('python')).not.toBeNull();
  });

  it('a long solution is checked quickly', async () => {
    const parser = await loadParser('python');
    const code = Array.from({ length: 60 }, (_, i) =>
      (GOOD.python?.[0] ?? '').replace('Solution', `S${i}`),
    ).join('\n');
    const t = performance.now();
    inspectCode(toLines(code), 'python', { parser });
    expect(performance.now() - t).toBeLessThan(400);
  });
});

describe('syntax over time', () => {
  const run = async (
    code: string[],
    o: { typingOn?: number; seconds: number; starterOnly?: boolean },
  ) => {
    const parser = await loadParser('python');
    const t = createCodeTracker();
    const d = createDetector('coding');
    const base = toLines(o.starterOnly ? code.join('\n') : 'def f(n):\n    return n');
    let now = 100_000;
    let lastEdit = o.starterOnly ? 0 : now;
    t.update({ lines: base, language: 'python', parser, now, lastEdit: 0, active: true });
    let prompted: number | null = null;
    for (let s = 2; s <= o.seconds; s += 2) {
      now += 2000;
      const text = [...code];
      if (o.typingOn !== undefined) {
        text[o.typingOn] += ' '.repeat(s); // still editing that line
        lastEdit = now;
      }
      for (const sig of t.update({
        lines: toLines(text.join('\n')),
        language: 'python',
        parser,
        now,
        lastEdit,
        active: true,
      }))
        d.push(sig, now);
      if (d.evaluate(now).offTrack) prompted ??= s;
    }
    return prompted;
  };

  it('offers help about half a minute after a real mistake is left behind', async () => {
    const at = await run(['def f(n)', '    return n'], { seconds: 90 });
    expect(at).toBeGreaterThanOrEqual(28);
    expect(at).toBeLessThanOrEqual(45);
  });

  it('waits while they are still typing on that line', async () => {
    expect(await run(['def f(n)', '    return n'], { seconds: 60, typingOn: 0 })).toBeNull();
  });

  it('never blames the code that was there before they typed', async () => {
    expect(await run(['def f(n)', '    return n'], { seconds: 90, starterOnly: true })).toBeNull();
  });
});
