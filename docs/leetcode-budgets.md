# LeetCode time budgets

Clippy waits longer on harder problems. The numbers below are the active minutes a
typical candidate spends before reaching for a hint (Practice) or the pace expected in
a live interview (Interview).

| Difficulty | Practice | Interview |
| ---------- | -------- | --------- |
| Easy       | 20 min   | 15 min    |
| Medium     | 35 min   | 25 min    |
| Hard       | 50 min   | 40 min    |

How Clippy uses them (`extension/src/core/detector.ts`, `CONFIGS.coding.time`):

- **Before 35% of the budget**: stays quiet while you are getting somewhere. It speaks up
  early only when you look off track: 3+ failed runs, 2+ full rewrites, or code that is
  clearly wrong (`core/code-health.ts`): mashed keys for about 8 s, a syntax error for about
  30 s, or a line that does nothing or brackets that can't match for about 45 s. The clock
  waits while you are still typing on that line.
- **Past 50%**: time starts adding to the struggle score (2 points at 100%, capped at 4).
- **Past 150%**: asks even without other evidence.
- Only _active_ time counts: the tab is visible and you did something in the last two
  minutes. An accepted **Submit** stops the clock and the prompts for that problem.
  Passing the samples with **Run** only clears the struggle score.

## Sources

There is no official standard. These are community and prep-site guidelines; the
budgets sit in the middle of their ranges.

- [The productive struggle rule for LeetCode (DEV)](https://dev.to/alex_hunter_44f4c9ed6671e/stuck-for-hours-the-productive-struggle-rule-for-leetcode-2ab6): 20–30 / 30–45 / 45–60 min before seeking help.
- [How to LeetCode: a year of LeetCoding challenges](https://leetcode.com/discuss/post/1124635/how-to-leetcode-what-i-learned-from-a-year-of-leetcoding-challenge-problems/): 20 min easy, 40 min medium, unlocking hints every 10 min.
- [Blind: LeetCode medium time to solve](https://www.teamblind.com/post/leetcode-medium-time-to-solve-zzuw7km2) and [duration guideline](https://www.teamblind.com/post/duration-guideline-to-solving-leetcode-problems-dkh2rvq7): ~20 min easy/medium and ~40 min hard in interviews.
- [Design Gurus: how long should a coding problem take in an interview](https://designgurus.io/answers/detail/how-long-should-a-coding-problem-take-in-an-interview): 10–15 / 20–30 / 35–45 min.
- [AlgoMaster: time management in coding interviews](https://algomaster.io/learn/dsa/time-management-in-coding-interviews).
