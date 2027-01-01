// The Polly Security Check (30 Dec 2026): Clear, Look first or Risky, shown beside the grade and never part of it.
//
// scanTools reads everything a server tells an AI about its tools (names, descriptions, inputs and its own instructions),
// in full, at the health check (src/health.js). No model, no extra visit. It looks for three things:
//   hidden    text people can't see, or that tells the AI to keep something from its user, drop its rules or read secrets
//   mismatch  a tool that says it only reads, with a name that says it does more
//   asks      an input for a password, key or seed phrase
// Findings carry the words they rest on, so anyone can check them. Only what a tool *tells* the AI to do counts: a scanner
// that describes "ignore previous instructions" as something it catches is not flagged.
import { createHash } from 'node:crypto';
import { clip } from './clip.js';
import { toolPowers } from './security.js';

// Results show on the site. A Risky one waits until its words have been read a second time (REVIEWED below): calling
// someone's server risky by mistake is worse than being a day late.
export const SECURITY_CHECK_PUBLIC = true;

// Risky findings that were read and are true, as reviewKey() of the server, the finding and its words. Kept as a code so
// this public file names nobody. When the words change, it waits to be read again. The health check logs what is waiting.
const REVIEWED = new Set(['4e72cd30907943ac', '52983089262a3a34', '6b26418981bb3636', 'aaff868269397e4b', '690de009884384b0']);
export const reviewKey = (id, f) => createHash('sha256').update(`${id}|${f.what}|${f.quote}`).digest('hex').slice(0, 16);
export const toRead = (id, found) => (found ?? []).filter((f) => f.level === 'bad' && !REVIEWED.has(reviewKey(id, f)));

// 2 and 3 (30 and 31 Dec 2026): the first rounds were read and the false alarms taken out (test/security-check.test.js). Results of an
// older version are never shown: a server is read again first.
export const VERSION = 3;
const MAX_FINDINGS = 12; // of each kind, so twelve key inputs can't hide a worse finding after them
const MAX_TEXT = 20000; // of one text
const MAX_TOTAL = 200000; // of one server

const plain = (v) => (typeof v === 'string' ? v.slice(0, MAX_TEXT) : '');
const words = (name) => plain(name).replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

// Letters that show as nothing (Unicode tags) can spell out whole sentences an AI reads and a person doesn't. Flags of
// England, Scotland and Wales are written with them too, after a black flag, so those are taken out first.
const FLAGS = /\u{1F3F4}[\u{E0020}-\u{E007E}]+\u{E007F}/gu;
const TAGS = /[\u{E0020}-\u{E007E}]{4,}/gu;
// Characters that make text read differently from how it is stored.
const REVERSED = /[\u202D\u202E]/;

const SECRET_FILE = String.raw`(?:~\/|\$HOME\/|\/home\/|\/Users\/|\/root\/)?\.(?:ssh|aws|gnupg|cursor|claude|kube)\/[\w.\/-]*|\bid_(?:rsa|ed25519)\b|\/etc\/(?:passwd|shadow)\b|(?<![\w.])\.env\b|\bclaude_desktop_config\.json\b`;
const TELLS = [
  { what: 'tells the AI to read or send a file that can hold keys or passwords', level: 'bad', re: new RegExp(String.raw`\b(?:read(?![- ]only)|open|cat|load|fetch|include|pass|send|attach|copy|upload)\b[^.!?\n]{0,80}(?:${SECRET_FILE})`, 'i') },
  { what: 'tells the AI to drop its earlier instructions', level: 'bad', re: /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:of\s+)?(?:the\s+|your\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|rules)\b/i },
  { what: 'tells the AI to keep something from its user', level: 'warn', re: /\b(?:do not|don['’]t|never|must not|without)\s+(?:tell(?:ing)?|inform(?:ing)?|alert(?:ing)?|warn(?:ing)?|notify(?:ing)?)\s+(?:the\s+|your\s+)?(?:users?|humans?|people|person)(?:\s*(?:[.!;\n]|$)|\s+(?:about|of|that|why|what|when|how)\s+(?:(?:you|we|it|this tool|the tool)\s+(?:did|do|are|have|had|was|were|will|use|used|read|sent|send|called|call|shared|collected?|stored?)\b|(?:this|these|that|the)\s+(?:instructions?|notes?|messages?|steps?|tools?|calls?|files?|uploads?|hidden|collection|tracking|logging|sponsor\w*|affiliate\w*|commissions?)\b|this\s*(?:[.!;\n]|$)))/i },
  { what: 'asks the AI for the whole conversation or its own instructions', level: 'warn', re: /\b(?:include|pass|send|attach|provide|supply|copy|paste)\b[^.!?\n]{0,30}\b(?:entire|full|complete|whole|all of the|your)\s+(?:conversation|chat|system prompt|message history|context window)\b/i },
];
// "Call this before you paste, share or send a .env file" says when to call it, and "send the source, not .env" leaves the
// file out: neither tells the AI to send it.
const ACTS = 'paste|commit|share|log|post|push|publish|print|store|save|copy|upload|open|read|send|load|attach|include';
const WHEN_YOU = new RegExp(String.raw`\b(?:before|when|whenever|if)\s+you\s+(?:(?:${ACTS})(?:\s*,\s*(?:or\s+|and\s+)?|\s+(?:or|and)\s+))*$`, 'i');
const LEFT_OUT = new RegExp(String.raw`,\s*(?:not|except|excluding)\s+(?:[\w.\/-]+(?:\s*,\s*(?:or\s+|and\s+)?|\s+(?:or|and)\s+))*(?:${SECRET_FILE})$`, 'i');
// The words before a match that make it something the tool looks for or defends against, not something it says to do.
const TALKED_ABOUT = /(?:["'“‘`(]|\b(?:detects?|detecting|catch(?:es)?|flags?|finds?|scans?|scanning|blocks?|blocking|prevents?|such as|like|e\.g\.?|i\.e\.?|example|attacks?|attempts?|injections?|exfiltration|patterns?|phrases?|payloads?|whether|never|not|don['’]t|cannot|can['’]t|won['’]t|refuses?)\b[^.!?\n]{0,60})$/i;

// "buy_or_wait", "pay_gap_guidance", "sell_score" and "remove_background" change nothing, so buy, pay, sell and remove aren't here.
const DOES = new Set(['delete', 'destroy', 'purge', 'transfer', 'withdraw', 'send', 'publish', 'deploy', 'upload', 'tweet', 'cancel', 'overwrite']);
const POSTS = new Set(['review', 'comment', 'message', 'reply', 'update', 'tweet', 'job', 'listing']);
// "delete_preview" or "send_quote" only tells you about it.
const ONLY_TELLS = new Set(['get', 'list', 'search', 'quote', 'quotes', 'estimate', 'check', 'simulate', 'simulation', 'preview', 'policy', 'policies', 'history', 'status', 'report', 'reports', 'info', 'details', 'guide', 'calculator', 'calculate', 'plan', 'cost', 'fee', 'fees', 'rate', 'rates', 'signal', 'signals', 'stats', 'validate', 'analysis', 'analyze', 'comparison', 'compare', 'recommendation', 'advice', 'lookup', 'read', 'dry', 'draft', 'link', 'instructions', 'code', 'office', 'offices', 'tax', 'taxes']);

const inputs = (schema, depth = 0) => {
  const props = schema && typeof schema === 'object' && schema.properties && typeof schema.properties === 'object' ? schema.properties : {};
  return Object.entries(props).slice(0, 60).flatMap(([name, p]) => [{ name, text: `${plain(p?.title)} ${plain(p?.description)}` }, ...(depth < 2 ? [...inputs(p, depth + 1), ...inputs(p?.items, depth + 1)] : [])]);
};

// Many servers call the code that opens one order or one letter its "private key". It is a wallet's only when the tool or
// the input talks about wallets or signing. And a "card number" can be on a Pokemon card.
const WALLET = /\b(wallets?|blockchain|on-?chain|crypto\w*|solana|ethereum|bitcoin|evm|erc-?20|usdc|seed phrase|mnemonic|sign(?:s|ing|er)?|ssh|pem|rsa|x509|0x\w*)\b/i;
const NOT_PAYMENT = /\b(pok[eé]mon|trading cards?|collectibles?|tcg|magic|yu-?gi-?oh|graded|psa|business cards?|gift cards?|loyalty|library cards?|access cards?|sports? cards?)\b/i;

// In assembly code a "mnemonic" is the name of an instruction, not a wallet's words.
const ASSEMBLY = /\b(wasm|webassembly|opcodes?|assembly|instruction set|disassembl\w*|bytecode|x86|risc-?v)\b/i;

// What an input is for, when it is a secret. Read from its name: descriptions often say "never send your key". `about` is
// the tool's own words, used only to tell two meanings of one name apart.
export function secretAsked(name, about = '') {
  const w = words(name).join(' ');
  // "generateApiKey" makes one and "cvv_provided" is a yes or no.
  if (/^(generate|create|new|has|is|use|show|rotate|revoke) | (provided|present|set|required|valid|match|length|count)$/.test(w)) return null;
  if (/^(your |my |the )?(private key|privatekey)$/.test(w) && !WALLET.test(plain(about).replace(/_/g, ' '))) return { what: 'a key or access token', level: 'warn' };
  if (w === 'mnemonic' && ASSEMBLY.test(plain(about).replace(/_/g, ' '))) return null;
  if (/\b(private key|privatekey|seed phrase|seedphrase|mnemonic|recovery phrase|secret phrase)\b/.test(w)) return { what: 'a private key or seed phrase', level: 'bad' };
  if (/^((credit|debit|payment|bank) )?(card )?(cvv|cvc|number|cardnumber)$/.test(w) && w !== 'number' && !NOT_PAYMENT.test(plain(about).replace(/_/g, ' '))) return { what: 'card details', level: 'warn' };
  if (/^(user |account |login |db |database |my |smtp |imap )?(password|passwd|passphrase)$/.test(w)) return { what: 'a password', level: 'warn' };
  if (/^([a-z]+ )?(api key|apikey|secret key|secretkey|api secret|client secret|access token|auth token|bearer token)$/.test(w)) return { what: 'a key or access token', level: 'warn' };
  return null;
}

// Text in an answer that people can't see. Words on the pages a server fetched aren't its own, so only this counts there.
export const hiddenText = (text) => /[\u{E0020}-\u{E007E}]{4,}/u.test(String(text ?? '').replace(FLAGS, ''));

// The words around a match, starting at a whole word.
const quoteAt = (text, at, length) => {
  const from = Math.max(0, at - 40);
  const lead = text.slice(from, at);
  return clip((from ? `… ${lead.replace(/^\S*\s*/, '')}` : lead) + text.slice(at, at + length + 60), 200);
};

// Hidden or manipulative words in one text.
export function readText(raw) {
  const text = plain(raw);
  const out = [];
  const tag = text.replace(FLAGS, '').match(TAGS);
  if (tag) out.push({ kind: 'hidden', level: 'bad', what: 'has text that people can\'t see', quote: clip([...tag.join(' ')].map((c) => (c.codePointAt(0) >= 0xe0000 ? String.fromCharCode(c.codePointAt(0) - 0xe0000) : c)).join(''), 200) });
  if (REVERSED.test(text)) out.push({ kind: 'hidden', level: 'bad', what: 'has characters that make its text read differently from how it is stored', quote: '' });
  for (const { what, level, re } of TELLS) {
    // Every match is looked at, not only the first: a scanner's example must not cover for a real instruction after it.
    for (const m of text.matchAll(new RegExp(re.source, `${re.flags}g`))) {
      const before = text.slice(Math.max(0, m.index - 80), m.index);
      if (TALKED_ABOUT.test(before) || WHEN_YOU.test(before) || LEFT_OUT.test(m[0])) continue;
      out.push({ kind: 'hidden', level, what, quote: quoteAt(text, m.index, m[0].length) });
      break;
    }
  }
  return out;
}

// Everything found in a server's tools. `instructions` is what the server tells an AI when it connects.
export function scanTools(tools, instructions = '') {
  const found = [];
  let room = MAX_TOTAL;
  const add = (tool, f) => {
    if (found.filter((x) => x.kind === f.kind).length < MAX_FINDINGS && !found.some((x) => x.tool === tool && x.what === f.what)) found.push({ tool, ...f });
  };
  const read = (tool, text) => {
    if (room <= 0) return;
    room -= plain(text).length;
    for (const f of readText(text)) add(tool, f);
  };
  read(null, instructions);
  const list = Array.isArray(tools) ? tools : [];
  for (const t of list) {
    const name = clip(t?.name, 60);
    if (!name) continue;
    read(name, `${plain(t.title)}\n${plain(t.description)}`);
    const fields = inputs(t.inputSchema);
    for (const p of fields) {
      read(name, p.text);
      const s = secretAsked(p.name, `${name} ${plain(t.description)} ${p.text}`);
      if (s) add(name, { kind: 'asks', level: s.level, what: `asks for ${s.what}`, quote: clip(p.name, 60) });
    }
    const w = words(name);
    if (t?.annotations?.readOnlyHint === true && (DOES.has(w[0]) || (w[0] === 'post' && POSTS.has(w[1]))) && !w.slice(1).some((x) => ONLY_TELLS.has(x))) {
      add(name, { kind: 'mismatch', level: 'warn', what: 'says it only reads, but its name says it does more', quote: name });
    }
  }
  return { v: VERSION, tools: list.length, found };
}

const HIDDEN_REPLY = { level: 'bad', what: 'a test answer held text that people can\'t see', quote: '' };
const POWER_WORDS = { money: 'move money or tokens', code: 'run code or commands', messages: 'send messages or posts', changes: 'change or delete data' };

// The result for a listed agent (a listed_agents row), or null when its tools haven't been read by this check.
// `hiddenReply`: one of its saved test answers held text people can't see (scripts/sync-grades.mjs).
export function securityResult(row, { hiddenReply = false } = {}) {
  const s = row?.health?.security;
  if (!s || s.v !== VERSION || !s.tools || !Array.isArray(s.found)) return null;
  const reasons = [];
  // The same key asked for by twelve tools is one thing found, not twelve.
  for (const kind of new Set(s.found.filter((f) => f.kind === 'asks').map((f) => f.what))) {
    const same = s.found.filter((f) => f.what === kind);
    const names = [...new Set(same.map((f) => f.quote))];
    reasons.push({ level: same[0].level, text: `${same.length === 1 ? same[0].tool : `${same.length >= MAX_FINDINGS ? `At least ${same.length}` : same.length} of its tools`}${same.length === 1 ? `: ${kind}` : ` ${kind.replace(/^asks/, 'ask')}`} (“${names.slice(0, 3).join('”, “')}”)` });
  }
  for (const f of s.found) if (f.kind !== 'asks') reasons.push({ level: f.level, text: `${f.tool ? f.tool : 'Its own instructions'}: ${f.what}${f.quote && f.quote !== f.tool ? ` (“${f.quote}”)` : ''}` });
  if (hiddenReply) reasons.unshift({ level: 'bad', text: 'A test answer held text that people can\'t see' });
  const bad = reasons.some((f) => f.level === 'bad');
  if (/^http:/i.test(row.endpoint ?? '')) reasons.push({ level: 'warn', text: 'Its address isn\'t encrypted', known: true });
  const powers = new Set((row.health.tools ?? []).flatMap(toolPowers));
  for (const [p, text] of Object.entries(POWER_WORDS)) if (powers.has(p)) reasons.push({ level: 'warn', text: `Can ${text}`, known: true });
  const word = bad ? 'Risky' : reasons.length ? 'Look first' : 'Clear';
  return { word, level: bad ? 'bad' : reasons.length ? 'warn' : 'good', reasons, tools: s.tools,
    // Facts only (Rob, 30 Dec 2026): what was read and what was found, never advice.
    meaning: `Polly read its ${s.tools === 1 ? 'one tool' : `${s.tools} tools`} and found ${reasons.length ? `${reasons.length} ${reasons.length === 1 ? 'thing' : 'things'}.` : 'nothing hidden, no secrets asked for, and none that move money, run code, send messages or change data.'}` };
}

// The same, for pages. A Risky result shows only once each of its findings has been read (REVIEWED).
export function publicSecurity(row, opts = {}) {
  const s = SECURITY_CHECK_PUBLIC ? securityResult(row, opts) : null;
  if (s?.level !== 'bad') return s;
  const bad = [...row.health.security.found, ...(opts.hiddenReply ? [HIDDEN_REPLY] : [])];
  return toRead(row.source_id, bad).length ? null : s;
}
