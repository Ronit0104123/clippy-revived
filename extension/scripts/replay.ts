// Replays a recorded signal stream through the detector and prints the score timeline.
// Usage: npm run replay -w @clippy/extension [-- fixtures/other.json]
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { CONFIGS, createDetector } from '../src/core/detector';
import { PageTypeSchema } from '../src/shared/messages';
import type { Signal } from '../src/core/signals';

const Recording = z.object({
  pageType: PageTypeSchema,
  events: z.array(
    z.object({ t: z.number().min(0), signal: z.custom<Signal>((v) => typeof v === 'object') }),
  ),
});

const file = process.argv[2] ?? 'fixtures/coding-session.json';
const rec = Recording.parse(JSON.parse(readFileSync(file, 'utf8')));
const d = createDetector(rec.pageType);
const threshold = CONFIGS[rec.pageType].threshold;
const end = Math.max(...rec.events.map((e) => e.t)) + 30;

console.log(`${file}  (${rec.pageType}, threshold ${threshold})\n`);
let i = 0;
for (let t = 0; t <= end; t += 30) {
  const fired: string[] = [];
  while (i < rec.events.length && rec.events[i]!.t <= t) {
    const e = rec.events[i++]!;
    d.push(e.signal, e.t * 1000);
    fired.push(e.signal.kind);
  }
  const ev = d.evaluate(t * 1000);
  const s = ev.score;
  const prompt = d.shouldPrompt(t * 1000);
  if (prompt) d.markPrompted(t * 1000);
  const bar = '█'.repeat(Math.round(s.score * 4)).padEnd(32);
  const flag = prompt ? ' ● PROMPT "Looks tricky. Want help?"' : ev.struggling ? ' ●' : '';
  console.log(
    `${String(t).padStart(4)}s ${s.score.toFixed(2).padStart(5)} ${bar}${flag}  ${fired.join(', ')}`,
  );
}
console.log('\nfinal evidence:', d.score(end * 1000).evidence);
