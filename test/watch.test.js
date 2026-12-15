import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from '../src/db.js';
import { createApp } from '../src/routes.js';
import { outages, outageLength, watchName } from '../src/watch.js';
import { isDisallowed } from '../src/crawlers.js';

const config = { baseUrl: 'http://localhost', sessionSecret: 's', adminPassword: 'pw', graderUrl: 'https://grader.example', linkedin: {}, google: {}, github: {} };

test('outages pair each down with the next back, newest first', () => {
  const rows = [
    { ref: 'mcp:com.a/x', source: 'mcp', source_id: 'com.a/x', name: 'X', kind: 'back', note: null, at: '2026-12-12T09:00:00Z' },
    { ref: 'mcp:com.a/x', source: 'mcp', source_id: 'com.a/x', name: 'X', kind: 'down', note: 'HTTP 503', at: '2026-12-11T09:00:00Z' },
    { ref: 'cheap-first', source: 'mcp', source_id: 'io.github.robd-hub/cheap-first', name: 'Cheap First', kind: 'down', note: 'timeout', at: '2026-12-13T01:00:00Z' },
  ];
  const o = outages(rows);
  assert.deepEqual(o.map((x) => [x.ref, x.length]), [['cheap-first', null], ['mcp:com.a/x', '24 hours']]);
  assert.equal(outageLength(3 * 864e5), '3 days');
});

test('a busy answer (HTTP 429) is not an outage, and untitled listings show their full id', () => {
  const rows = [
    { ref: 'mcp:com.b/site', source: 'mcp', source_id: 'com.b/site', name: 'site', kind: 'back', note: null, at: '2026-12-12T09:00:00Z' },
    { ref: 'mcp:com.b/site', source: 'mcp', source_id: 'com.b/site', name: 'site', kind: 'down', note: 'Answered 429', at: '2026-12-11T09:00:00Z' },
    { ref: 'mcp:com.b/site', source: 'mcp', source_id: 'com.b/site', name: 'site', kind: 'down', note: 'Answered 503', at: '2026-12-13T09:00:00Z' },
  ];
  const o = outages(rows);
  assert.equal(o.length, 1, 'only the 503 counts');
  assert.equal(o[0].note, 'Answered 503');
  assert.equal(o[0].backAt, null);
  assert.equal(watchName(o[0]), 'com.b/site');
  assert.equal(watchName({ ref: 'mcp:com.a/x', sourceId: 'com.a/x', name: 'Weather' }), 'Weather');
  assert.equal(watchName({ ref: 'cheap-first', sourceId: 'io.github.robd-hub/cheap-first', name: 'Cheap First' }), 'Cheap First');
});

test('the watch log page and JSON show recorded outages, and only watched agents are recorded', async () => {
  const db = await connect();
  await db.watch.record([{ ref: 'mcp:com.a/x', source: 'mcp', source_id: 'com.a/x', name: 'Weather X', kind: 'down', note: 'HTTP 503' }]);
  const app = createApp({ db, config, getHeadlines: async () => [], writeStories: null, sendEmail: null, now: () => new Date() });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/watch`)).text();
    assert.match(page, /Polly's watch log/);
    assert.match(page, /Weather X[\s\S]*?Still down/);
    assert.match(page, /href="\/listed\/mcp\/com\.a\/x"/);
    assert.match(page, /id="downgrades"/);
    assert.ok(!(await (await fetch(`${base}/watch?kind=downgrades`)).text()).includes('id="outages"'));
    const json = await (await fetch(`${base}/api/watch.json`)).json();
    assert.equal(json.outages[0].stillDown, true);
    assert.ok(Array.isArray(json.downgrades));
    assert.equal(isDisallowed('/api/watch.json'), false);
  } finally { server.close(); }
});
