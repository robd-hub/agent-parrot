// Trust chain tools for the MCP server at POST /mcp (stage 3), beside hire_check. They call the same code as the
// HTTP API: plan_chain is free with no key; open_chain and record_step need a free API key (sent as X-API-Key on the
// MCP request) and only work once receipts are open; chain_receipt reads a signed receipt (and closes it for its opener).
import { planError, HANDOFF, MAX_STEPS } from './chains.js';
import { chainCheckAnswer, withHealth } from './chain-routes.js';
import { chainService } from './chain-receipts.js';

const stepSchema = {
  type: 'object',
  properties: {
    agent: { type: 'string', description: 'The agent: its Agent Report Card id, its web address, "mcp:<registry name>" or "erc8004:<chain>:<agent id>".' },
    job: { type: 'string', description: 'Optional job id (see /api/check/jobs) to use its score on that kind of job.' },
    label: { type: 'string', description: 'Optional short name for the step, e.g. "Draft the report".' },
    handoff: { type: 'string', enum: Object.keys(HANDOFF), description: 'Optional: does this step\'s output fit the next step\'s input?' },
  },
  required: ['agent'],
};
const fingerprint = { type: 'string', pattern: '^sha256:[0-9a-f]{64}$', description: 'SHA-256 of the exact bytes, as "sha256:<64 hex>". Never the content itself.' };

export const CHAIN_TOOLS = [
  { name: 'plan_chain', title: 'Check a chain of agents before hiring it',
    description: 'Before a job that passes from one AI agent to the next, send the planned steps in order. Returns one chain score from independent grades '
      + '(the weakest step, less 2% per extra handoff), pass, caution or fail, the weakest step, and each step\'s working. An untested agent means no chain score. Free, read-only, saves nothing.',
    inputSchema: { type: 'object', properties: { job: { type: 'string', description: 'Optional name for the whole job.' }, steps: { type: 'array', maxItems: MAX_STEPS, items: stepSchema } }, required: ['steps'] },
    annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: 'open_chain', title: 'Open a chain receipt',
    description: 'Start a receipt for a real chain of agents. Returns a chain id and the "Polly-Chain" header value to pass to the next agent. Needs a free API key.',
    inputSchema: { type: 'object', properties: { job: { type: 'string' }, steps: { type: 'array', maxItems: MAX_STEPS, items: stepSchema } } },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
  { name: 'record_step', title: 'Record one step of a chain',
    description: 'Record the step you just did in a chain: your step number, the step before you, which agent did it, and fingerprints of what came in and went out. '
      + 'Only fingerprints are kept, never content. Returns the chain score so far. Needs a free API key.',
    inputSchema: { type: 'object', properties: {
      chain_id: { type: 'string', description: 'From the Polly-Chain header or open_chain.' },
      step: { type: 'integer', minimum: 1 }, parent: { type: 'integer', minimum: 1 },
      ...stepSchema.properties, input: fingerprint, output: fingerprint,
      ms: { type: 'integer', minimum: 0 }, costUsd: { type: 'number', minimum: 0 },
    }, required: ['chain_id', 'step', 'agent'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: 'chain_receipt', title: 'Read a chain receipt',
    description: 'Read the signed receipt of a chain: every recorded step, the grades as they stood then, and the chain score. Set close to true (with the key that opened it) to close the chain first.',
    inputSchema: { type: 'object', properties: { chain_id: { type: 'string' }, close: { type: 'boolean' } }, required: ['chain_id'] },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];

export function chainMcp({ config, db, now = () => new Date() }) {
  const svc = chainService({ config, db, now });
  const ok = (body) => ({ content: [{ type: 'text', text: JSON.stringify(body) }], structuredContent: body });
  const err = (text) => ({ isError: true, content: [{ type: 'text', text }] });
  const out = (r) => (r.status >= 400 ? err(r.body.error ?? 'That did not work.') : ok(r.body));

  return {
    tools: CHAIN_TOOLS,
    async call(name, args, { apiKey } = {}) {
      switch (name) {
        case 'plan_chain': {
          const plan = { ...(typeof args.job === 'string' ? { job: args.job.slice(0, 120) } : {}), steps: Array.isArray(args.steps) ? args.steps.map((s) => ({ agent: s?.agent, job: s?.job, label: s?.label, handoff: s?.handoff })) : args.steps };
          const bad = planError(plan);
          if (bad) return err(bad);
          return ok(chainCheckAnswer(await withHealth(plan, db), { baseUrl: config.baseUrl, graderUrl: config.graderUrl, now: now().getTime() }));
        }
        case 'open_chain': return out(await svc.open(apiKey, args));
        case 'record_step': {
          const { chain_id: id, ...step } = args;
          return out(await svc.record(apiKey, id, step));
        }
        case 'chain_receipt': {
          if (args.close === true) return out(await svc.close(apiKey, args.chain_id));
          return out(await svc.read(args.chain_id));
        }
        default: return null;
      }
    },
  };
}

