import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plainText, roundsFor, gameNumber, FIRST_DAY, poolSize, ROUNDS_PER_DAY } from '../src/game.js';

test('plainText turns markdown and maths markup into readable text', () => {
  assert.equal(plainText('Now use the clue that **Ana is not on Monday**.'), 'Now use the clue that Ana is not on Monday.');
  assert.equal(plainText('### Therefore:\n- **Cara: Monday**\n  - *nested* `code`'), 'Therefore:\n• Cara: Monday\n  • nested code');
  assert.equal(plainText('\\[\nA = 1000 \\times 1.15\n\\]\n\nWhere \\(P = 1000\\)'), 'A = 1000 × 1.15\n\nWhere P = 1000');
  assert.equal(plainText('| Item | Owner |\n|---|---|\n| Budget | Priya |'), 'Item · Owner\nBudget · Priya');
  assert.equal(plainText('See [the docs](https://example.com) and snake_case_name, 3 * 4 = 12.'), 'See the docs and snake_case_name, 3 * 4 = 12.');
});

test('no game round shows markdown, on any day of a full cycle', () => {
  const marks = /\*\*|^#{1,6} |^\s*[-*] |\\\[|\\\(|^\|.*\|$|`/m;
  const days = Math.ceil(poolSize() / ROUNDS_PER_DAY) + 1;
  for (let d = 0; d < days; d++) {
    const day = new Date(Date.parse(`${FIRST_DAY}T00:00:00Z`) + d * 864e5).toISOString().slice(0, 10);
    for (const r of roundsFor(day)) for (const text of [r.question, ...r.answers, r.why]) {
      assert.doesNotMatch(text, marks, `round ${r.id} on game #${gameNumber(day)}`);
    }
  }
  // The planted rounds really did have markdown before.
  const planted = JSON.parse(readFileSync(new URL('../data/game-rounds.json', import.meta.url), 'utf8'));
  assert.ok(planted.filter((r) => marks.test(r.wrong) || marks.test(r.right)).length >= 3);
});

test('game answers are not cut off in a fixed-height box', () => {
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  const rule = css.match(/\.game-answer \.text \{[^}]*\}/)[0];
  assert.doesNotMatch(rule, /max-height|overflow:\s*auto/);
});
