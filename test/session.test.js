import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeNext, signInHref } from '../src/session.js';

test('safeNext only keeps a same-origin relative path', () => {
  assert.equal(safeNext('/claim?ref=mcp:io.github.ada/weather'), '/claim?ref=mcp:io.github.ada/weather');
  assert.equal(safeNext('/claim?ref=erc8004:8453:7'), '/claim?ref=erc8004:8453:7');
  assert.equal(safeNext('/claim'), '/claim');
  for (const bad of [
    '',
    'claim',
    'https://evil.example/',
    'http://evil.example/',
    '//evil.example',
    '//evil.example/claim',
    '/\\evil.example',
    '/\\/evil.example',
    '/claim next',
    '/signin',
    '/signup',
    '/auth/github',
    '/me',
    '/join',
    `/${'a'.repeat(300)}`,
    ['/claim', '//evil.example'],
    null,
    undefined,
  ]) {
    assert.equal(safeNext(bad), null, String(bad));
  }
});

test('signInHref puts a safe next path on the sign-in address', () => {
  assert.equal(signInHref('/claim?ref=mcp:ai.meshive/meshive'), `/signin?next=${encodeURIComponent('/claim?ref=mcp:ai.meshive/meshive')}`);
  assert.equal(signInHref('/claim?ref=erc8004:8453:55867', 'signup'), `/signup?next=${encodeURIComponent('/claim?ref=erc8004:8453:55867')}`);
  assert.equal(signInHref('//evil.example'), '/signin');
  assert.equal(signInHref('https://evil.example/'), '/signin');
});
