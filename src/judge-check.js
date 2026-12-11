// The judge check: how often the cheap judges catch planted errors and wrongly fail clean answers. Run each quarter
// by the grader (Agent Report Card src/lib/judgeCheck.ts, data/judge-check/) on SERV only; data/judge-check.json is
// its latest full run, copied by `npm run sync-grades`. Display only: nothing here changes a grade.
import fs from 'node:fs';

const FILE = new URL('../data/judge-check.json', import.meta.url);

export function loadJudgeCheck(file = FILE) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export const JUDGE_CHECK = loadJudgeCheck();

// The figures we publish, from a run's summary. Null when no full run has been made yet.
export function judgeCheckFigures(run = JUDGE_CHECK) {
  const s = run?.complete ? run.summary : null;
  if (!s) return null;
  const n = (r) => ({ count: Number(r?.hits ?? 0), of: Number(r?.total ?? 0), pct: r?.rate ?? null });
  return {
    date: run.date,
    quarter: run.quarter,
    setVersion: run.setVersion,
    judges: [run.judges?.a, run.judges?.b].filter(Boolean),
    flawed: Number(s.flawed),
    clean: Number(s.clean),
    caught: n(s.pair.caught),
    sentUp: n(s.pair.sentUp),
    missed: n(s.pair.missed),
    falseAlarms: n(s.pair.falseAlarms),
    reppoSample: run.reppoSample ?? null,
  };
}
