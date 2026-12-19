import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pub = new URL('../public/', import.meta.url);

test('3D Polly artwork files are there and small enough for the web', () => {
  for (const name of ['peek', 'detective', 'phone', 'portrait', 'deep-peek', 'directory', 'claim', 'game', 'reader', 'cost-check']) {
    const buf = readFileSync(new URL(`polly/${name}.jpg`, pub));
    assert.equal(buf.readUInt16BE(0), 0xffd8, `${name}.jpg is a JPEG`);
    assert.ok(buf.length < 80_000, `${name}.jpg is under 80 KB`);
  }
});

test('the sharing image is 1200 by 630', () => {
  const buf = readFileSync(new URL('og.png', pub));
  assert.deepEqual([buf.readUInt32BE(16), buf.readUInt32BE(20)], [1200, 630]);
});

test('page-specific 3D Pollys sit on their own pages', () => {
  const pages = [['directory-views.js', 'directory'], ['mcp-category-views.js', 'directory'], ['claim-views.js', 'claim'], ['cost-check-views.js', 'cost-check'], ['views.js', 'game'], ['views.js', 'reader'], ['methodology-views.js', 'deep-peek']];
  for (const [file, name] of pages) {
    const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.ok(src.includes(`/polly/${name}.jpg`), `${file} shows ${name}`);
  }
});

test('pages that show 3D Polly point at files that exist', () => {
  const pages = { 'lite-check-views.js': 'peek', 'test-request-views.js': 'detective', 'methodology-views.js': 'detective', 'job-views.js': 'phone', 'views.js': 'portrait' };
  for (const [file, name] of Object.entries(pages)) {
    const src = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.ok(src.includes(`/polly/${name}.jpg`), `${file} shows ${name}`);
  }
});

test('the Pecking Order shows 3D Polly beside its title', async () => {
  const src = readFileSync(new URL('../src/views.js', import.meta.url), 'utf8');
  assert.match(src, /<h1>The Pecking Order<\/h1>[\s\S]{0,400}<img src="\/polly\/peek\.jpg" class="page-art"/);
});

test('pages point at the sharing image with a version, so X refreshes its cached preview', async () => {
  const { OG_IMAGE } = await import('../src/views.js');
  assert.match(OG_IMAGE, /^\/og\.png\?v=\d+$/);
  const src = readFileSync(new URL('../src/views.js', import.meta.url), 'utf8');
  assert.ok(!src.includes("'/og.png'"), 'no unversioned og.png links left in views.js');
});
