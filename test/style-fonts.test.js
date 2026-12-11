import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const rule = (selector) => css.split('\n').find((line) => line.startsWith(`${selector} {`)) ?? '';

test('scores use Plus Jakarta Sans with even-width figures, not the code font', () => {
  for (const selector of ['.num', '.pecking-mini .pscore', '.mv']) {
    const line = rule(selector);
    assert.match(line, /font-family: var\(--body\)/, selector);
    assert.match(line, /font-variant-numeric: tabular-nums/, selector);
    assert.doesNotMatch(line, /var\(--mono\)/, selector);
  }
});

test('code keeps JetBrains Mono', () => {
  assert.match(rule('code'), /font-family: var\(--mono\)/);
});

test('headings use Plus Jakarta Sans and no Bricolage file is loaded', async () => {
  assert.match(css, /--head: 'Plus Jakarta Sans'/);
  assert.doesNotMatch(css, /Bricolage/);
  const views = readFileSync(new URL('../src/views.js', import.meta.url), 'utf8');
  assert.doesNotMatch(views, /bricolage/i);
});
