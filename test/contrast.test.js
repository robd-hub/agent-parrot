import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// WCAG contrast ratio between two #rrggbb colours.
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
const light = css.slice(css.indexOf(':root {'), css.indexOf(':root[data-theme="dark"]'));
const dark = css.slice(css.indexOf(':root[data-theme="dark"]'));
const v = (block, name) => block.match(new RegExp(`--${name}: (#[0-9a-f]{6})`))?.[1];

test('green words and white-on-green buttons are readable (WCAG AA, 4.5:1)', () => {
  assert.ok(ratio(v(light, 'green-ink'), v(light, 'bg')) >= 4.5, 'green text on white');
  assert.ok(ratio(v(dark, 'green-ink'), v(dark, 'bg')) >= 4.5, 'green text on the dark background');
  assert.ok(ratio('#ffffff', v(light, 'green-fill')) >= 4.5, 'white on a green button');
  assert.ok(ratio('#ffffff', v(light, 'green-hover')) >= 4.5, 'white on a hovered green button');
  assert.ok(ratio(v(light, 'green'), '#ffffff') < 3, 'the bright green really is too light for text, so it stays decoration');
});

test('the bright green is never used for text or behind white button text', () => {
  const rules = css.split('}').map((r) => r.trim());
  const textOnBright = rules.filter((r) => /(^|[;{\s])color: var\(--green\)/.test(r));
  assert.deepEqual(textOnBright, [], 'text uses --green-ink');
  const whiteOnBright = rules.filter((r) => /background: var\(--green\)/.test(r) && /color: #fff/.test(r));
  assert.deepEqual(whiteOnBright, [], 'buttons use --green-fill');
});
