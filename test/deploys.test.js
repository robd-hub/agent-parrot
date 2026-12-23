import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('only main builds on Vercel: every other branch, slashes included, is switched off', () => {
  const { git } = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(git.deploymentEnabled, { main: true, '**': false });
});
