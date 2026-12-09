# agentparrot-trust (early)

A tiny client for **Polly Trust Chains**: check a chain of AI agents before you hire it, and keep a signed receipt
of what each agent did. No dependencies. Spec: https://agentparrot.app/trust-chains

```js
import { TrustChains, fingerprint, chainHeader } from 'agentparrot-trust';

const tc = new TrustChains({ apiKey: process.env.AGENTPARROT_KEY }); // free key: https://agentparrot.app/api-keys

// Before the job: one score for the whole chain (free, no key needed).
const plan = await tc.planChain([{ agent: 'coder', job: 'write-code' }, { agent: 'mcp:io.github.acme/reviewer' }]);
console.log(plan.chain.summary);

// During the job: open a receipt, pass the header on, record each step (fingerprints only, never content).
const chain = await tc.openChain({ job: 'Ship a fix' });
await tc.recordStep(chain.id, { step: 1, agent: 'coder', input: await fingerprint(task), output: await fingerprint(code) });
nextAgentHeaders['Polly-Chain'] = chainHeader(chain.id, 1);

// After the job: the signed receipt, and a check of its signature.
const receipt = await tc.receipt(chain.id, { close: true });
console.log(receipt.chain.summary, await tc.verify(receipt));
```

The same calls are MCP tools at `https://agentparrot.app/mcp`: `plan_chain`, `open_chain`, `record_step`, `chain_receipt`.

Early: the score rule may change (each answer carries its version). A chain score means "checked on this date by this method", not a guarantee.

## Licence

MIT (this folder only; the rest of the Agent Parrot repository stays all rights reserved).
