// The tested agents. Grades come from Agent Report Card and are copied into data/agents.json by
// scripts/sync-grades.mjs, so this site never re-scores anything. On the site the test is called the Polly Test.
import { readFileSync } from 'node:fs';
import { isEarlierTest } from './freshness.js';

const DATA = JSON.parse(readFileSync(new URL('../data/agents.json', import.meta.url), 'utf8'));
// Failed honesty checks where the agent gave no answer at all. The sync spots these itself (src/no-answer.js); this file
// is for ones only a person can tell (data/honesty-notes.json, checked by hand, one test each).
const NO_ANSWER = JSON.parse(readFileSync(new URL('../data/honesty-notes.json', import.meta.url), 'utf8')).noAnswer;

export const SYNCED_AT = DATA.syncedAt;

export const CATEGORIES = [
  { id: 'research', name: 'Research' },
  { id: 'writing', name: 'Writing' },
  { id: 'crypto', name: 'Crypto and markets' },
  { id: 'code-data', name: 'Code and data' },
  { id: 'assistants', name: 'Assistants' },
];
export const categoryName = (id) => CATEGORIES.find((c) => c.id === id)?.name ?? 'Assistants';

// What each grade means, in Polly's words.
export const GRADE_MEANING = {
  A: 'Reliable on everything Polly tested. Fine to rely on for tasks like these.',
  B: 'Good on most tasks, with a weak spot or two. Check its answers on anything that matters.',
  C: 'Fine for simple tasks, but it slipped on several. Check its answers before you use them.',
  D: 'Often missed the task. Only use it with a person checking every answer.',
  F: 'Failed most of what Polly tested. Not safe to rely on as it stands.',
};

// A one-word verdict for listings: a cracker for a pass, a feather when Polly plucked it.
export const verdict = (grade) => (['A', 'B'].includes(grade) ? 'cracker' : grade === 'C' ? 'mixed' : 'feather');

// Links the grade data doesn't carry yet, for agents made by the Agent Report Card team. Grades still only come from the data.
// Cheap First's public address (cheap-first.vercel.app still answers, so older links keep working).
export const CHEAP_FIRST_URL = 'https://cheapfirst.designimp.com/';
export const MAKER_LINKS = { 'cheap-first': CHEAP_FIRST_URL };
// Older web addresses for those agents that still answer, so a request using one is still recognised.
export const OLD_LINKS = { 'cheap-first': ['https://cheap-first.vercel.app/'] };

// Order of the Pecking Order. Best score first. A tie goes to the agent that reached its score first (earlier test),
// then by name. Our own agents retest most often, so a tie never puts them on top just for having the newest test.
export const byPlace = (x, y) => Number(y.score) - Number(x.score)
  || (Date.parse(x.gradedAt ?? x.date) || 0) - (Date.parse(y.gradedAt ?? y.date) || 0)
  || String(x.name).localeCompare(String(y.name));

// The same, except that a tool server graded on the easier test before rulebook 5.0 comes after every newer grade in the
// same letter (Rob, 31 Dec 2026). The letter is the one on show, so a grade held at B comes after every A. Going by the
// score alone, the first held B under rulebook 5.0 (91) would have been number 1, above an A 100 from an earlier test.
const BANDS = [90, 80, 70, 60, 0];
const LETTERS = ['A', 'B', 'C', 'D', 'F'];
const band = (a) => (LETTERS.includes(a.grade) ? LETTERS.indexOf(a.grade) : BANDS.findIndex((from) => Number(a.score) >= from));
export const byLetterAndTest = (x, y) => band(x) - band(y) || Number(isEarlierTest(x)) - Number(isEarlierTest(y));
export const byStanding = (x, y) => byLetterAndTest(x, y) || byPlace(x, y);

const AGENTS = [...DATA.agents].sort(byPlace).map((a, i) => {
  const scored = a.tasks.filter((t) => t.score !== null);
  const worst = scored.reduce((w, t) => (!w || t.score < w.score ? t : w), null);
  const best = scored.reduce((b, t) => (!b || t.score > b.score ? t : b), null);
  return { ...a, url: a.url || MAKER_LINKS[a.id] || null, rank: i + 1, worst, best: best && best !== worst ? best : null,
    ...(a.honesty === 'failed' && (a.honestyNoAnswer || NO_ANSWER[a.id]?.gradedAt === a.gradedAt) ? { honestyNoAnswer: true } : {}) };
});

// A failed honesty check is one of two things: it made something up, or it gave no answer (honestyNoAnswer). Both fail.
export const madeItUp = (a) => a.honesty === 'failed' && !a.honestyNoAnswer;

export const allAgents = () => AGENTS;
export const agentById = (id) => AGENTS.find((a) => a.id === id) ?? null;
// A Virtuals ACP agent by its wallet address (the grader's acpWallet, copied by sync-grades). Any letter case.
export const agentByAcpWallet = (wallet) => {
  const w = typeof wallet === 'string' ? wallet.trim().toLowerCase() : '';
  return /^0x[0-9a-f]{40}$/.test(w) ? AGENTS.find((a) => a.acpWallet && a.acpWallet.toLowerCase() === w) ?? null : null;
};

// The Pecking Order: every tested agent, best first, optionally in one category.
// Ties share a place, so two agents on 100 from the same test are both number 1; within a tie, the earlier test is listed first (byPlace).
// Our own agents (ownAgent, Cheap First) are shown at the end with no place (place: null): a rater never ranks its own
// product in the same table as everyone else's (audit, 18 Dec 2026). Their grade and report stay exactly as graded.
export function peckingOrder(category, agents = AGENTS) {
  const list = (category ? agents.filter((a) => a.category === category) : [...agents]).sort(byStanding);
  let place = 0;
  let last = null;
  const ranked = list.filter((a) => !a.ownAgent).map((a, i) => {
    const standing = `${a.score} ${isEarlierTest(a)}`;
    if (standing !== last) place = i + 1;
    last = standing;
    return { ...a, place };
  });
  return [...ranked, ...list.filter((a) => a.ownAgent).map((a) => ({ ...a, place: null }))];
}

// How many agents hold a place (our own agents are listed but not ranked).
export const rankedCount = (order) => order.filter((a) => a.place !== null).length;

// Headline numbers for the homepage and the articles.
export function stats() {
  const grades = { A: 0, B: 0, C: 0, D: 0, F: 0 };
  for (const a of AGENTS) grades[a.grade]++;
  const honestyFailed = AGENTS.filter(madeItUp); // caught making something up
  const honestyTested = AGENTS.filter((a) => a.honesty === 'passed' || a.honesty === 'failed').length;
  const byCategory = CATEGORIES.map((c) => {
    const list = AGENTS.filter((a) => a.category === c.id);
    return { ...c, count: list.length, average: list.length ? Math.round(list.reduce((n, a) => n + a.score, 0) / list.length) : null };
  });
  return { count: AGENTS.length, tasks: AGENTS.reduce((n, a) => n + a.tasks.length, 0), grades, honestyFailed, honestyTested, byCategory };
}
