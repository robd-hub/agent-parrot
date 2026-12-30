// HTML for claiming a listing (see src/claims.js), the "Claimed by its maker" label and the badge image.
import { esc, layout, dateLabel, siteUrl, gradeBadge, noGradeBadge, BRAND, pageOgImage } from './views.js';
import { signInHref } from './session.js';
import { displayName } from './review-views.js';
import { GRADE_PRICE_USD, REGRADE_PRICE_USD, usd } from './prices.js';

export const CLAIM_NOTICES = {
  claimed: ['notice', "It's yours. Your agent now shows \"Claimed by its maker\", and your badge is ready below."],
  taken: ['error', 'Someone has already claimed this agent.'],
  github: ['error', "The GitHub account you signed in with isn't the one this listing names. Sign in with that account, or use the code below."],
  wallet: ['error', "That signature didn't come from the wallet that owns this agent on-chain. Switch to that wallet and try again."],
  notfound: ['error', "We couldn't find your code yet. Check the file is public and holds the whole line, then try again. Some sites take a few minutes to update."],
  checked: ['notice', 'Done. The result of the basic check is below.'],
  slow: ['error', `You ran the check a few minutes ago. Please try again shortly.`],
  noaddress: ['error', "This listing has no address we can check, so there's no basic check for it yet."],
  notyours: ['error', 'Only the person who claimed this agent can do that.'],
  released: ['notice', "You've given up your claim. Anyone who can prove they own it can claim it now."],
  alertson: ['notice', "Alerts are on. We'll email you if your agent stops answering, and again when it's back."],
  alertsoff: ['notice', "Alerts are off. We won't email you about this agent going down."],
  edited: ['notice', 'Saved. Your listing now shows your words.'],
  tested: ['error', "Polly Tested agents show the confirmed facts from their test, so they can't be edited here. Email us if something is wrong."],
  baddescription: ['error', 'The description is too long. Keep it under 300 characters.'],
  badwebsite: ['error', 'The website must be a full https:// address.'],
  badlogo: ['error', 'The logo must be a full https:// address of an image.'],
};

const noticeHtml = (code) => {
  const n = CLAIM_NOTICES[code];
  return n ? `<p class="${n[0]}">${esc(n[1])}</p>` : '';
};

// The label beside an agent's name, or a small invitation to claim it.
export function claimTag({ ref, claim }) {
  const href = `/claim?ref=${encodeURIComponent(ref)}`;
  return claim
    ? `<a class="tag tag-claimed" href="${esc(href)}" title="${esc(`Claimed by ${displayName(claim)}, who proved they own it (${methodName(claim.method)}). Claiming doesn't change any grade.`)}">Claimed by its maker</a>`
    : `<a class="tag tag-unclaimed" href="${esc(href)}" title="Built this agent? Prove it's yours and get a badge">Is this yours? Claim it</a>`;
}

const methodName = (m) => ({ github: 'GitHub sign-in', file: 'a file on its website', repo: 'a file in its code repo', wallet: 'a signature from its owner wallet' }[m] ?? m);

function checkBlock({ check, canCheck, mine, ref }) {
  const result = check
    ? `<p class="check-result ${check.up ? 'ok' : 'bad'}"><b>${check.up ? 'Up' : 'Down'}</b>${check.up ? `, ${Number(check.tools)}${check.toolsMore ? '+' : ''} ${check.tools === 1 ? 'tool' : 'tools'}` : ''}${Number.isFinite(check.latency) ? `, replied in ${(check.latency / 1000).toFixed(1)}s` : ''}, checked ${esc(dateLabel(check.at))}</p>
       ${!check.up && check.note ? `<p class="muted small">${esc(check.note)}</p>` : ''}`
    : `<p class="muted">${canCheck ? 'Not checked yet.' : "This listing names no address we can check, so there's no basic check yet."}</p>`;
  return `<section class="card section"><h2>Free basic check</h2>
    <p>Does it answer, what tools does it list, and how fast does it reply. It says whether your agent is <b>alive</b>, never whether it's <b>good</b>, so it gives no score or grade. We run it on our own about once a day.</p>
    ${result}
    ${mine && canCheck ? `<form method="post" action="/claim/check"><input type="hidden" name="ref" value="${esc(ref)}"><button type="submit" class="ghost">Check now</button></form>` : ''}
  </section>`;
}

// The look-and-colour picker with a live preview and the code to copy (public/badge.js). Used for the claim badge
// here and the "Peeked by Polly" badge (src/peek-badge-views.js). `key`/`value` is the badge's query (ref=… or id=…).
export function tailorBlock({ path, key, value, link, alt, idp, title, intro, note }) {
  const q = `${key}=${encodeURIComponent(value)}&style=dark`;
  const img = siteUrl(`${path}?${q}`);
  const md = `[![${alt}](${img})](${link})`;
  const html = `<a href="${link}"><img src="${img}" alt="${alt}"></a>`;
  const look = (v, name, checked) => `<label class="badge-opt"><input type="radio" name="${idp}-style" value="${v}"${checked ? ' checked' : ''}> ${name}</label>`;
  return `<section class="card section badge-tailor" id="${idp}" data-base="${esc(siteUrl(path))}" data-path="${esc(path)}" data-key="${esc(key)}" data-value="${esc(value)}" data-link="${esc(link)}" data-alt="${esc(alt)}"><h2>${esc(title)}</h2>
    <p>${intro}</p>
    <div class="badge-controls">
      <fieldset><legend class="small muted">Look</legend>${look('dark', 'Dark card', true)}${look('light', 'Light card')}${look('rosette', 'Rosette')}${look('flat', 'Classic README badge')}</fieldset>
      <p class="badge-colour"><label class="small muted" for="${idp}-accent">Your colour</label><input type="color" id="${idp}-accent" data-b="accent" value="#12b76a"> <button type="button" class="ghost small" data-b="reset">Use Agent Parrot green</button></p>
    </div>
    <p class="badge-preview" data-b="preview"><img data-b="img" src="${esc(`${path}?${q}`)}" alt="${esc(alt)}"></p>
    <p class="invite-link"><label class="small muted" for="${idp}-md">For a GitHub README</label><span class="copy-row"><input id="${idp}-md" data-b="md" readonly value="${esc(md)}" onclick="this.select()"><button type="button" class="ghost small" data-copy="${idp}-md" aria-label="Copy the README code">Copy</button></span></p>
    <p class="invite-link"><label class="small muted" for="${idp}-html">For a website</label><span class="copy-row"><input id="${idp}-html" data-b="html" readonly value="${esc(html)}" onclick="this.select()"><button type="button" class="ghost small" data-copy="${idp}-html" aria-label="Copy the website code">Copy</button></span></p>
    ${note ? `<p class="small muted">${note}</p>` : ''}
  </section><script src="/badge.js" defer></script><script src="/copy.js" defer></script>`;
}

// "Your badge": the maker picks a look and their own colour, sees it live and copies the code.
function badgeBlock({ agent }) {
  return tailorBlock({ path: '/badge.svg', key: 'ref', value: agent.ref, link: siteUrl(`${agent.path}?from=badge`), alt: 'Agent Parrot', idp: 'badge', title: 'Your badge',
    intro: "Make it match your site: pick a look and your own brand colour, then paste the code once. The badge redraws itself after every check or test, so it's always current. If your agent goes down, it says so.",
    note: 'Your colour is used for a pass or a good grade. A down or low result always shows in amber or red, whatever colour you pick.' });
}

function nudgeBlock({ agent }) {
  const href = `/request?ref=${encodeURIComponent(agent.ref)}&from=claim`;
  return agent.tested
    ? `<section class="card cta-card section"><img src="/parrot.svg" width="56" height="56" alt="">
        <div><h2>Improved it since ${esc(dateLabel(agent.tested.gradedAt))}?</h2>
          <p>A retest is ${usd(REGRADE_PRICE_USD)}. Your page, your place in the Pecking Order and your badge update with the new grade.</p>
          <a class="btn" href="${esc(href)}">Get retested</a></div></section>`
    : `<section class="card cta-card section"><img src="/parrot.svg" width="56" height="56" alt="">
        <div><h2>Your spot in the Pecking Order is empty</h2>
          <p>The basic check says your agent is alive. Only a Full Polly Test says it's good: real tasks for its job, an honesty check and two independent judges. ${usd(GRADE_PRICE_USD)}, and your badge then shows your grade.</p>
          <a class="btn" href="${esc(href)}">Get Polly Tested to take your place</a></div></section>`;
}

function proveBlock({ agent, member, joined, byGithub, token, walletMessage }) {
  const { logins, hosts, repos, wallets = [] } = agent.targets;
  if (!member) {
    const onChain = String(agent.ref ?? '').startsWith('erc8004:') || agent.row?.source === 'erc8004';
    // MCP listings are proved by the GitHub account the registry already checked. On-chain agents are proved
    // by a signature from the owner wallet, the same way the /claim landing page says.
    const line = onChain
      ? "Sign in to claim it. It's free. On-chain (ERC-8004) agents are claimed by signing in and signing with the owner wallet."
      : "Sign in to claim it. It's free, and if your agent is in the MCP Registry under your GitHub name, signing in with GitHub is all it takes.";
    const next = `/claim?ref=${encodeURIComponent(agent.ref)}`;
    return `<section class="card section"><h2>Is this yours?</h2>
      <p>${line}</p>
      <p><a class="btn" href="${esc(signInHref(next))}">Sign in to claim</a></p></section>`;
  }
  if (!joined) return `<section class="card section"><h2>Is this yours?</h2><p>Finish joining first, then come back to claim it.</p><p><a class="btn" href="/join">Finish joining</a></p></section>`;
  const ref = `<input type="hidden" name="ref" value="${esc(agent.ref)}">`;
  const github = logins.length
    ? `<div class="claim-way"><h3>With GitHub <span class="muted small">quickest</span></h3>
       ${byGithub
        ? `<p>You signed in as <b>${esc(member.github_login)}</b>, the account the registry checked for this listing.</p>
           <form method="post" action="/claim">${ref}<input type="hidden" name="method" value="github"><button type="submit">Claim it now</button></form>`
        : `<p>This listing belongs to the GitHub account <b>${esc(logins.join(', '))}</b>. ${member.github_login ? `You signed in as ${esc(member.github_login)}.` : "You didn't sign in with GitHub."} <a href="${esc(`/auth/github?next=${encodeURIComponent(`/claim?ref=${encodeURIComponent(agent.ref)}`)}`)}">Sign in with GitHub</a> as that account to claim it in one click.</p>`}</div>`
    : '';
  // On-chain agents: sign a message with the owner wallet (public/claim-wallet.js asks the browser wallet to sign).
  const wallet = wallets.length
    ? `${logins.length ? '<p class="or-divider"><span>or</span></p>' : ''}<div class="claim-way"><h3>With your wallet <span class="muted small">quickest for on-chain agents</span></h3>
       <p>This agent is owned on-chain by <code>${esc(wallets.join(', '))}</code>. Sign a short message with that wallet to prove it's yours. It's free: no transaction, no fee.</p>
       <form method="post" action="/claim" class="wallet-claim" data-message="${esc(walletMessage ?? '')}" data-wallet="${esc(wallets[0])}">${ref}<input type="hidden" name="method" value="wallet"><input type="hidden" name="signature" value="">
         <button type="submit">Sign with my wallet</button><p class="muted small wallet-status" role="status"></p></form>
       <noscript><p class="muted small">Signing needs JavaScript and a browser wallet such as MetaMask or Coinbase Wallet.</p></noscript></div>
       <script src="/claim-wallet.js" defer></script>`
    : '';
  const places = [
    ...hosts.map((h) => `<li><code>https://${esc(h)}/.well-known/agent-parrot.txt</code></li>`),
    ...repos.map((r) => `<li><code>agent-parrot.txt</code> at the top of <a href="${esc(r)}" target="_blank" rel="noopener nofollow">${esc(r.replace('https://github.com/', ''))}</a></li>`),
  ];
  const file = places.length
    ? `${logins.length || wallets.length ? '<p class="or-divider"><span>or</span></p>' : ''}<div class="claim-way"><h3>With a code</h3>
       <ol class="claim-steps">
         <li><span>Copy your code. It's only for you and this agent.</span>
           <p class="invite-link"><input readonly value="${esc(token)}" aria-label="Your claim code" onclick="this.select()"></p></li>
         <li><span>Put it in a public file in one of these places:</span><ul class="plain-list">${places.join('')}</ul></li>
         <li><span>Ask us to check.</span>
           <form method="post" action="/claim">${ref}<input type="hidden" name="method" value="code"><button type="submit">I've added it, check now</button></form>
           <p class="muted small">You can take the file down once your claim is through.</p></li>
       </ol></div>`
    : '';
  return `<section class="card section"><h2>Prove it's yours</h2>
    <p>We only accept proof from the places this agent's own listing names, so nobody has to take anyone's word for it.</p>
    ${github}${wallet}${file}
    ${!github && !wallet && !file ? '<p class="muted">This listing names no GitHub account, owner wallet, website or code repo we can check, so it can\'t be claimed yet.</p>' : ''}
  </section>`;
}

const CLAIM_DESCRIPTION = 'Claim your agent on Agent Parrot. Prove you built it and get your name on the listing, a badge for your README, a free Polly Peek and a path to a Full Polly Test.';

function claimHit(r) {
  const href = `/claim?ref=${encodeURIComponent(r.ref)}`;
  const desc = r.description ? `<span class="agent-desc">${esc(String(r.description).slice(0, 160))}</span>` : '';
  return `<div class="agent-card">
      ${r.grade ? gradeBadge(r.grade) : noGradeBadge()}
      <span class="agent-main"><strong><a href="${esc(r.path)}">${esc(r.name)}</a></strong><span class="muted small">${esc(r.note)}</span>${desc}</span>
      <a class="btn small" href="${esc(href)}">Claim it</a>
    </div>`;
}

// /claim with no listing chosen: the page makers are sent to. A real ?ref= still uses claimPage.
export function claimLandingPage({ query = '', hits = [], listedTotal = 0, moreListed = false, missingRef = false, member = null, claims = { mine: [], found: [] } } = {}) {
  const joined = Boolean(member?.consent_at);
  const found = memberClaimsBlock(claims);
  const results = query
    ? (hits.length
      ? `<p class="muted small">${hits.length.toLocaleString('en-GB')} ${hits.length === 1 ? 'match' : 'matches'} for "${esc(query)}". Pick yours to claim it.</p>
         <div class="agent-list claim-hits">${hits.map(claimHit).join('')}</div>
         <p class="muted small">${moreListed ? `<a href="/listed?q=${esc(encodeURIComponent(query))}">See all ${Number(listedTotal).toLocaleString('en-GB')} untested matches</a>` : `Not there? <a href="/listed?q=${esc(encodeURIComponent(query))}">See every match in All agents</a>`}.</p>`
      : `<p class="muted">No agents match "${esc(query)}". We copy the Official MCP Registry and ERC-8004 every day, so a new listing can take a day to show up. You can also <a href="/request">request a Full Polly Test</a>.</p>`)
    : '<p class="muted small">Search by name or what it does. Polly keeps the Official MCP Registry, the ERC-8004 registry, and every agent she has already tested.</p>';
  const next = query ? `/claim?q=${encodeURIComponent(query)}` : '/claim';
  const signIn = !member
    ? `<p>Sign in with GitHub and Polly looks for listings under your name. <a href="${esc(signInHref(next))}">Sign in</a> or <a href="${esc(signInHref(next, 'signup'))}">sign up free</a>.</p>`
    : joined ? '' : '<p><a class="btn" href="/join">Finish joining</a> to claim a listing. It\'s free.</p>';
  return layout('Claim your listing', `
    <section class="page-head with-art"><div>
      <p class="eyebrow">For builders · Claim your listing</p>
      <h1>Claim your agent</h1>
      <p class="lead">Built one of the agents on Agent Parrot? Put your name on it. It's free, and you don't need a grade to start.</p>
    </div><img src="/polly/claim.jpg" class="page-art" width="180" height="180" alt="">
    </section>
    <div class="steps claim-gains">
      <div class="step"><h3>The listing is yours</h3><p>Prove you built it and the page shows "Claimed by its maker". One owner per agent, so visitors know who built it.</p></div>
      <div class="step"><h3>Your details</h3><p>Your name goes on the listing, and you can set its description, website and logo yourself.</p></div>
      <div class="step"><h3>A badge</h3><p>A badge for your README or website. It says the listing is claimed, and once you're Polly Tested it shows your grade. If the agent goes down, the badge says so. Peeked Strong already? <a href="/peeked-strong-badge">Get that badge now</a>, no claim needed.</p></div>
      <div class="step"><h3>A free Polly Peek</h3><p>A quick look in about a minute: Strong, Mixed or Weak, and what to fix first, private to you. Polly also checks daily that it answers. <a href="/peek">Run a Polly Peek</a>.</p></div>
      <div class="step"><h3>Get Polly Tested</h3><p>Real tasks, an honesty check and two judges. ${usd(GRADE_PRICE_USD)}, then your badge shows the grade and you take a place in the <a href="/agents">Pecking Order</a>.</p></div>
    </div>
    <section class="card section">
      <h2>How to claim it</h2>
      <ol class="plain-list">
        <li>Find your agent below, or open its page and press <b>Is this yours? Claim it</b>.</li>
        ${member && joined
          ? `<li>You're signed in${member.github_login ? ` as <b>${esc(member.github_login)}</b>` : ''}. If the MCP Registry lists the agent under that GitHub name, that's the proof.</li>`
          : '<li>Sign in. It\'s free. If the MCP Registry lists the agent under your GitHub name, signing in with that account is the proof.</li>'}
        <li>Otherwise Polly gives you a code. Put it in a public file on the website or code repo the listing already names, and she checks it. You can take the file down once the claim is through.</li>
      </ol>
      <p class="muted small">On-chain (ERC-8004) agents are claimed by signing with their owner wallet.</p>
    </section>
    ${found}
    <section class="card section" id="find">
      <h2>Find your listing</h2>
      ${missingRef ? '<p class="error">That link doesn\'t match a listing Polly knows. Search for your agent below.</p>' : ''}
      ${signIn}
      <form method="get" action="/claim" class="listed-search" role="search">
        <label class="sr-only" for="claim-q">Search agents</label>
        <input id="claim-q" name="q" value="${esc(query)}" maxlength="80" placeholder="Search by name or what it does">
        <button type="submit">Search</button>
      </form>
      ${results}
      <p class="small"><a href="/listed">Browse every untested listing</a></p>
    </section>
    ${member ? '' : `<section class="card cta-card section"><img src="/parrot.svg" width="56" height="56" alt="">
      <div><h2>Polly wants a name on it</h2>
        <p>Sign in, find your agent and claim it. Then the badge is yours, and a Full Polly Test can put you in the Pecking Order.</p>
        <p class="cta-actions"><a class="btn" href="${esc(signInHref(next))}">Sign in to claim</a> <a class="btn ghost" href="${esc(signInHref(next, 'signup'))}">Sign up free</a></p></div></section>`}
    `, { description: CLAIM_DESCRIPTION, ogImage: pageOgImage('claim') });
}

// The owner's form for what their listing says. Blank fields fall back to what the directory says.
function editBlock({ agent, claim }) {
  const e = claim.edits ?? {};
  return `<section class="card section"><h2>Edit your listing</h2>
    <p class="muted small">Leave a box empty to keep what ${esc(agent.row?.source === 'erc8004' ? 'the ERC-8004 registry' : 'the MCP Registry')} says. Your page shows these came from you.</p>
    <form method="post" action="/claim/edit" class="stack">
      <input type="hidden" name="ref" value="${esc(agent.ref)}">
      <label>Description <span class="muted small">(up to 300 characters)</span>
        <textarea name="description" maxlength="300" rows="3" placeholder="${esc(agent.row?.description ?? '')}">${esc(e.description ?? '')}</textarea></label>
      <label>Website <input type="url" name="website" maxlength="300" placeholder="https://" value="${esc(e.website ?? '')}"></label>
      <label>Logo address <span class="muted small">(an https link to a square image)</span>
        <input type="url" name="logo" maxlength="300" placeholder="https://" value="${esc(e.logo ?? '')}"></label>
      <button type="submit">Save</button>
    </form>${claim.edited_at ? `<p class="muted small">Last saved ${esc(dateLabel(claim.edited_at))}.</p>` : ''}
  </section>`;
}

// The owner's switch for "your agent is down" emails. Only agents with an address get checked, so only they get it.
function alertsBlock({ ref, claim, member, canCheck }) {
  if (!canCheck) return '';
  const on = claim.alerts !== false;
  const email = member?.email && member.email_verified ? member.email : null;
  return `<section class="card section"><h2>Down alerts</h2>
    ${email
    ? `<p>${on ? `We email <b>${esc(email)}</b> if this agent stops answering our regular check, and again when it's back. At most one email a day.` : 'Alerts are off for this agent.'}</p>
      <form method="post" action="/claim/alerts"><input type="hidden" name="ref" value="${esc(ref)}"><input type="hidden" name="on" value="${on ? 'no' : 'yes'}">
      <button type="submit" class="${on ? 'ghost' : ''}">${on ? 'Turn alerts off' : 'Turn alerts on'}</button></form>`
    : '<p class="muted">We don\'t have a confirmed email for you, so we can\'t send alerts. Sign in with email or Google to add one.</p>'}
  </section>`;
}

// The email an owner gets when their claimed agent stops answering, or answers again.
export function claimAlertEmail({ to, firstName, agentName, up, note, claimUrl, stopUrl }) {
  const hi = firstName ? `Hi ${firstName},` : 'Hi,';
  const subject = up ? `${agentName} is answering again` : `${agentName} stopped answering`;
  const lines = up
    ? [`Good news: ${agentName} answered our check again.`]
    : [`${agentName} didn't answer our regular check${note ? ` (${note})` : ''}.`, 'It may be a short blip. We check again within a day and will tell you when it\'s back.'];
  const text = [hi, '', ...lines, '', `See the latest check and run one yourself: ${claimUrl}`, '',
    `You get this because you claimed ${agentName} on ${BRAND}.`, `Stop these emails: ${stopUrl}`].join('\n');
  const html = `<p>${esc(hi)}</p>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}
    <p><a href="${esc(claimUrl)}">See the latest check</a> and run one yourself.</p>
    <p style="color:#5b6b63;font-size:13px">You get this because you claimed ${esc(agentName)} on ${BRAND}. <a href="${esc(stopUrl)}" style="color:#5b6b63">Stop these emails</a></p>`;
  return { to, subject, text, html, headers: { 'List-Unsubscribe': `<${stopUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
}

// The emails when a claim's proof goes missing (stage 'missing') and when the claim lapses 30 days later ('lapsed').
export function claimLapseEmail({ to, firstName, agentName, stage, method, claimUrl, lapseDays }) {
  const hi = firstName ? `Hi ${firstName},` : 'Hi,';
  const what = method === 'wallet' ? 'the agent is no longer owned by the wallet you signed with' : method === 'github'
    ? 'the listing no longer names the GitHub account you signed in with'
    : "we couldn't find your agent-parrot.txt code where you put it";
  const lines = stage === 'lapsed'
    ? [`Your claim on ${agentName} has lapsed: ${what} for ${lapseDays} days.`, 'Your badge now says "not claimed". If it\'s still yours, you can claim it again in a minute.']
    : [`We check once a week that claimed agents are still claimed by the right person. This week ${what}.`,
      `If it's still yours, put it back and nothing changes. If it's still missing in ${lapseDays} days, your claim lapses.`];
  const subject = stage === 'lapsed' ? `Your claim on ${agentName} has lapsed` : `Is ${agentName} still yours?`;
  const text = [hi, '', ...lines, '', `${stage === 'lapsed' ? 'Claim it again' : 'Your claim page'}: ${claimUrl}`, '', `You get this because you claimed ${agentName} on ${BRAND}.`].join('\n');
  const html = `<p>${esc(hi)}</p>${lines.map((l) => `<p>${esc(l)}</p>`).join('')}
    <p><a href="${esc(claimUrl)}">${stage === 'lapsed' ? 'Claim it again' : 'Your claim page'}</a></p>
    <p style="color:#5b6b63;font-size:13px">You get this because you claimed ${esc(agentName)} on ${BRAND}.</p>`;
  return { to, subject, text, html };
}

// The page a "Stop these emails" link opens: one button, so a mail app's link preview can't switch alerts off.
export function stopAlertsPage({ action, agentName }) {
  return layout('Stop down alerts', `<section class="card narrow"><h1>Stop alerts for ${esc(agentName)}?</h1>
    <p>We won't email you when it goes down or comes back. You can switch them on again from its claim page.</p>
    <form method="post" action="${esc(action)}"><button type="submit">Yes, stop these emails</button></form></section>`);
}

export function claimPage({ agent, claim, member, joined, mine, byGithub, token, walletMessage, check, canCheck, notice, contactEmail, peeks = '' }) {
  const other = claim && !mine;
  return layout(`Claim ${agent.name}`, `
    <section class="page-head">
      <p class="eyebrow">For builders · Claim your listing</p>
      <h1>${mine ? `You own ${esc(agent.name)}` : other ? `${esc(agent.name)} is claimed` : `Claim ${esc(agent.name)}`}</h1>
      <p class="lead">${mine || other ? claimTag({ ref: agent.ref, claim }) : 'Built this agent? Prove it and you get a "Claimed by its maker" label, a free basic check and a badge for your README.'}</p>
      <p><a href="${esc(agent.path)}">Back to ${esc(agent.name)}</a></p>
    </section>
    ${noticeHtml(notice)}
    ${mine ? `${badgeBlock({ agent })}${peeks}${checkBlock({ check, canCheck, mine, ref: agent.ref })}${nudgeBlock({ agent })}
      ${agent.tested ? '' : editBlock({ agent, claim })}
      ${alertsBlock({ ref: agent.ref, claim, member, canCheck })}
      <section class="card section"><h2>Your claim</h2><p class="muted small">Claimed ${esc(dateLabel(claim.created_at))} with ${esc(methodName(claim.method))}.</p>
        <form method="post" action="/claim/release" onsubmit="return confirm('Give up your claim on this agent?')"><input type="hidden" name="ref" value="${esc(agent.ref)}"><button type="submit" class="ghost">Give up my claim</button></form></section>`
    : other ? `<section class="card section"><p>Someone proved they own this agent on ${esc(dateLabel(claim.created_at))}. Think that's wrong?${contactEmail ? ` Email <a href="mailto:${esc(contactEmail)}?subject=${encodeURIComponent(`Wrong claim: ${agent.ref}`)}">${esc(contactEmail)}</a> and Polly will look into it.` : ' Tell us and Polly will look into it.'}</p></section>
      ${checkBlock({ check, canCheck, mine: false, ref: agent.ref })}`
    : proveBlock({ agent, member, joined, byGithub, token, walletMessage })}
    `, { description: `Claim ${agent.name} on Agent Parrot: prove you built it and get a badge.`, ogImage: pageOgImage('claim') });
}

// The "found yours" box on a member's own page: their claims, and listings that look like theirs.
export function memberClaimsBlock({ mine, found }) {
  if (!mine.length && !found.length) return '';
  return `<section class="card">
    ${found.length ? `<h2>We found ${found.length === 1 ? 'an agent that looks' : `${Number(found.length)} agents that look`} like yours</h2>
      <p>The MCP Registry lists ${found.length === 1 ? 'it' : 'them'} under the GitHub account you signed in with. Claim ${found.length === 1 ? 'it' : 'them'} for a badge and a free basic check.</p>
      <ul class="plain-list">${found.map((r) => `<li><a href="/claim?ref=${esc(encodeURIComponent(`${r.source}:${r.source_id}`))}">Claim ${esc(r.name)}</a></li>`).join('')}</ul>` : ''}
    ${mine.length ? `<h2>Your agents</h2><ul class="plain-list">${mine.map((c) => `<li><a href="${esc(c.agent.path)}">${esc(c.agent.name)}</a> <span class="tag tag-claimed">Claimed</span> <a class="small" href="/claim?ref=${esc(encodeURIComponent(c.agent_ref))}">Badge and check</a></li>`).join('')}</ul>` : ''}
  </section>`;
}

export function adminClaimsPage({ claims }) {
  const rows = claims.map((c) => `<tr><td><a href="/claim?ref=${esc(encodeURIComponent(c.agent_ref))}">${esc(c.agent_ref)}</a></td>
    <td>${esc(c.name)}<br><span class="muted small">${esc(c.email ?? '')}${c.github_login ? ` · GitHub ${esc(c.github_login)}` : ''}</span></td>
    <td>${esc(methodName(c.method))}<br><span class="muted small">${esc(c.proof)}</span>${c.proof_missing_since ? `<br><span class="tag tag-fail">Proof missing since ${esc(dateLabel(c.proof_missing_since))}</span>` : ''}</td><td>${esc(dateLabel(c.created_at))}</td>
    <td>${c.badge_seen_at ? esc(dateLabel(c.badge_seen_at)) : '<span class="muted">Not yet</span>'}</td>
    <td>${c.edits ? `<span class="small">${esc([c.edits.description, c.edits.website, c.edits.logo].filter(Boolean).join(' · '))}</span>
      <form method="post" action="/admin/claims/clear-edits" class="inline" onsubmit="return confirm('Clear this owner\\'s edits?')"><input type="hidden" name="ref" value="${esc(c.agent_ref)}"><button type="submit" class="ghost small">Clear</button></form>` : '<span class="muted">None</span>'}</td>
    <td><form method="post" action="/admin/claims/remove" class="inline" onsubmit="return confirm('Remove this claim?')"><input type="hidden" name="ref" value="${esc(c.agent_ref)}"><button type="submit" class="danger">Remove</button></form></td></tr>`).join('');
  return layout('Claims', `<section class="card"><div class="card-head"><h1>Claimed listings</h1><a href="/admin">Back to admin</a></div>
    <p class="muted">Builders who proved they own an agent. Remove a claim if someone tells you it's wrong; the real owner can then claim it. Proof is looked for again each week; a claim lapses after 30 days without it.</p>
    <p><b>${claims.length}</b> claimed · <b>${claims.filter((c) => c.badge_seen_at).length}</b> with a badge seen somewhere</p>
    <div class="table-scroll"><table><thead><tr><th>Agent</th><th>Claimed by</th><th>How</th><th>When</th><th>Badge last seen</th><th>Owner's edits</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7" class="muted">No claims yet.</td></tr>'}</tbody></table></div></section>`, { wide: true });
}

// The badge comes in three looks so it suits the page it sits on:
//   flat  - the small grey-and-colour badge GitHub READMEs are full of (the default)
//   dark  - a rounded card with Polly's head, for dark websites
//   light - the same card for light websites
//   rosette - a round prize rosette, like the ones won at a show: scalloped ring, the grade in the middle, ribbon tails
// `accent` (six hex digits, no #) swaps Agent Parrot green for the site's own colour on the good states.
// Width is worked out from the text length, as SVG in an <img> can't measure text.
export const BADGE_STYLES = ['flat', 'dark', 'light', 'rosette'];
const COLOURS = { green: '#2f9e44', yellow: '#d4a017', red: '#d9480f', blue: '#1c7ed6', grey: '#868e96' };
const CARD_COLOURS = { green: '#12b76a', yellow: '#f5b400', red: '#f04438', blue: '#2e90fa', grey: '#98a2b3' };
const GRADE_FILL = { A: '#12b76a', B: '#66c61c', C: '#f5b400', D: '#f79009', F: '#f04438' };
const THEMES = {
  dark: { bg: '#0b1210', line: '#24352c', ink: '#e7efea', muted: '#9bada3' },
  light: { bg: '#ffffff', line: '#dfe7e2', ink: '#0e1a14', muted: '#56655d' },
};
const textWidth = (s) => [...s].reduce((w, ch) => w + (/[ilI.,:·|!']/.test(ch) ? 3.5 : /[mwMW]/.test(ch) ? 10 : /[A-Z0-9]/.test(ch) ? 7.5 : 6.5), 0);
export function badgeStyle(q = {}) {
  const style = BADGE_STYLES.includes(q.style) ? q.style : 'flat';
  const accent = /^[0-9a-f]{6}$/i.test(String(q.accent ?? '')) ? `#${String(q.accent).toLowerCase()}` : null;
  return { style, accent };
}
// `tint` lets the maker's colour stand in for a neutral (blue) badge too, such as "Peeked by Polly".
export function badgeSvg({ label = 'Agent Parrot', message, colour = 'grey', grade, score, style = 'flat', accent = null, tint = false, title: fullTitle = null, aside = '', check = false }) {
  // The flat shield grows with its text, so Requested/Unsolicited and the date fit there. The card and rosette
  // keep their size and carry the same words in the title, where a reader and a screen reader still get them.
  const titled = [fullTitle || `${label}: ${message}`, aside, check ? 'Blue check' : ''].filter(Boolean).join(' · ');
  const flatMessage = aside ? `${message} · ${aside}` : message;
  if (style === 'rosette') return badgeRosette({ check, label, message, colour, grade, score, accent, tint, fullTitle: titled });
  if (style === 'dark' || style === 'light') return badgeCard({ check, label, message, colour, grade, score, theme: THEMES[style], accent, tint, fullTitle: titled });
  const shown = flatMessage;
  const ck = check ? 17 : 0; // room for the blue check
  const lw = Math.round(textWidth(label) + 30 + ck); // room for the parrot dot
  const mw = Math.round(textWidth(shown) + 14);
  const w = lw + mw;
  const fill = ((colour === 'green' || tint) && accent) || (COLOURS[colour] ?? COLOURS.grey);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="20" role="img" aria-label="${esc(titled)}"><title>${esc(titled)}</title>
<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>
<clipPath id="r"><rect width="${w}" height="20" rx="3" fill="#fff"/></clipPath>
<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#333"/><rect x="${lw}" width="${mw}" height="20" fill="${fill}"/><rect width="${w}" height="20" fill="url(#s)"/></g>
<circle cx="11" cy="10" r="5" fill="#2f9e44"/><circle cx="13" cy="8.5" r="1.3" fill="#ffd43b"/><path d="M15.5 9.5l2.5 1-2.5 1z" fill="#ffd43b"/>
<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11">
<text x="${(lw + 18 - ck) / 2}" y="14">${esc(label)}</text><text x="${lw + mw / 2}" y="14">${esc(shown)}</text></g>${check ? badgeCheck(lw - 18, 3, 14) : ''}</svg>`;
}

// The blue check (src/blue-check.js) on a badge, `size` wide with its top left corner at x, y.
const badgeCheck = (x, y, size) => `<g transform="translate(${x} ${y}) scale(${size / 24})"><circle cx="12" cy="12" r="12" fill="#fff"/><circle cx="12" cy="12" r="10.6" fill="#1d7ff0"/><path d="M7 12.4l3.3 3.3 6.6-7" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>`;

// Polly (public/parrot.svg) drawn at 120x120, scaled down by the caller.
const POLLY = `<clipPath id="pd"><circle cx="100" cy="100" r="96"/></clipPath><circle cx="60" cy="60" r="57.6" fill="#0E3B2A"/>
<g transform="scale(.6)"><g clip-path="url(#pd)"><path d="M52 70 C40 54 40 34 56 22 C56 36 62 48 74 56 Z" fill="#12B76A"/><path d="M36 92 C22 82 16 64 24 50 C30 64 40 72 52 76 Z" fill="#12B76A"/><path d="M10 210 C0 120 30 40 104 34 C150 30 176 64 172 100 C168 140 140 160 132 210 Z" fill="#12B76A"/><path d="M44 128 C74 116 112 126 122 156 C128 176 118 196 104 212 L34 212 C30 180 32 150 44 128 Z" fill="#0A8F52"/></g>
<circle cx="118" cy="86" r="26" fill="#FFFFFF"/><circle cx="124" cy="84" r="13" fill="#0E1A14"/><circle cx="129" cy="79" r="4.5" fill="#FFFFFF"/>
<path d="M150 70 C170 64 192 78 190 104 C189 118 183 126 176 130 C177 114 168 104 150 102 Z" fill="#FFC531"/>
<path d="M150 102 C164 103 171 110 168 120 C160 122 152 116 148 108 Z" fill="#E0A100"/></g>`;

// Mix a #rrggbb colour with black (amount < 0) or white (amount > 0), for the rosette's shading.
function shade(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const to = amount < 0 ? 0 : 255;
  const a = Math.abs(amount);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * a));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// The rosette look: a pleated, scalloped ring in the result's colour with a gold edge, a white centre (the grade, or
// Polly when there is no grade), "AGENT PARROT" round the top, and a ribbon banner over two tails with the result.
function badgeRosette({ check, label, message, colour, grade, score, accent, tint = false, fullTitle = null }) {
  const tested = Boolean(grade);
  const good = colour === 'green' || tint;
  const tone = (good && accent) || (tested ? GRADE_FILL[grade] : CARD_COLOURS[colour]) || CARD_COLOURS.grey;
  const dark = shade(tone, -0.35);
  const light = shade(tone, 0.3);
  const banner = tested ? `Squawk ${Number(score)}` : message;
  const bw = Math.max(76, Math.round(textWidth(banner) * 0.98 + 22));
  const W = Math.max(120, bw + 8);
  const cx = W / 2;
  const cy = 58;
  const H = 150;
  const title = fullTitle || `${label}: ${message}`;
  const font = `font-family="'Plus Jakarta Sans','Inter','Segoe UI',Helvetica,Arial,sans-serif"`;
  const pt = (r, deg) => { const a = (deg * Math.PI) / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)].map((v) => v.toFixed(2)).join(' '); };
  // Scalloped edge: 28 round bumps, and pleats as alternating light and dark wedges.
  const N = 28;
  const bumps = Array.from({ length: N }, (_, i) => `<circle cx="${pt(50, (i * 360) / N).split(' ')[0]}" cy="${pt(50, (i * 360) / N).split(' ')[1]}" r="6.4"/>`).join('');
  const pleats = Array.from({ length: N }, (_, i) => {
    const a0 = (i * 360) / N; const a1 = a0 + 360 / N / 2;
    return `<path d="M${pt(35, a0)} L${pt(52, a0)} L${pt(52, a1)} L${pt(35, a1)} Z"/>`;
  }).join('');
  // Two ribbon tails with a notch cut in each end.
  const tail = (dir) => {
    const x = (v) => (cx + dir * v).toFixed(1);
    return `<path d="M${x(4)} ${cy + 30} L${x(26)} ${cy + 24} L${x(36)} ${H - 4} L${x(25)} ${H - 14} L${x(14)} ${H - 2} Z" fill="${dir < 0 ? tone : dark}"/>`;
  };
  const centre = tested
    ? `<text x="${cx}" y="${cy + 9}" text-anchor="middle" font-size="30" font-weight="800" fill="#0e1a14">${esc(grade)}</text>
<text x="${cx}" y="${cy + 21}" text-anchor="middle" font-size="6" font-weight="800" textLength="40" lengthAdjust="spacingAndGlyphs" fill="${dark}">POLLY TESTED</text>`
    : `<g transform="translate(${cx - 17} ${cy - 19}) scale(.283)">${POLLY}</g>`;
  const by = 104;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>
${tail(-1)}${tail(1)}
<g fill="${dark}">${bumps}</g>
<circle cx="${cx}" cy="${cy}" r="50" fill="${tone}"/>
<g fill="${light}" fill-opacity=".55">${pleats}</g>
<circle cx="${cx}" cy="${cy}" r="35" fill="#FFC531"/>
<circle cx="${cx}" cy="${cy}" r="31.5" fill="#ffffff"/>
<circle cx="${cx}" cy="${cy}" r="29" fill="none" stroke="${tone}" stroke-width=".8" stroke-dasharray="2 2"/>
<path id="ap-arc" d="M${pt(41.5, 180)} A41.5 41.5 0 0 1 ${pt(41.5, 0)}" fill="none"/>
<g ${font}>
<text font-size="8" font-weight="800" letter-spacing="1.4" fill="#ffffff"><textPath href="#ap-arc" startOffset="50%" text-anchor="middle">${esc(label.toUpperCase())}</textPath></text>
${centre}
<rect x="${cx - bw / 2}" y="${by}" width="${bw}" height="20" rx="4" fill="#0b1210" stroke="#FFC531" stroke-width="1.2"/>
<text x="${cx}" y="${by + 14}" text-anchor="middle" font-size="11" font-weight="800" fill="#ffffff">${esc(banner)}</text>
</g>${check ? badgeCheck(cx + 21, cy + 13, 22) : ''}</svg>`;
}

// The card look: Polly, a small "AGENT PARROT" line, the result underneath and, for a Polly Tested agent, the grade in a tile.
function badgeCard({ check, label, message, colour, grade, score, theme, accent, tint = false, fullTitle = null }) {
  const H = 40;
  const tested = Boolean(grade);
  const main = tested ? `Polly Tested · Squawk ${Number(score)}` : message;
  const kicker = label.toUpperCase();
  const textX = 42;
  const textW = Math.max(textWidth(kicker) * 0.78 + kicker.length * 1.1, textWidth(main) * 1.06);
  const tile = tested ? 28 : 0;
  const ck = check ? 19 : 0;
  const w = Math.round(textX + textW + ck + (tested ? 10 + tile : 0) + 12);
  const good = colour === 'green' || tint;
  const tone = (good && accent) || CARD_COLOURS[colour] || CARD_COLOURS.grey;
  const tileFill = (good && accent) || GRADE_FILL[grade] || CARD_COLOURS.grey;
  const title = fullTitle || `${label}: ${message}`;
  const font = `font-family="'Plus Jakarta Sans','Inter','Segoe UI',Helvetica,Arial,sans-serif"`;
  const dot = tested ? '' : `<circle cx="${textX + 3}" cy="25.5" r="3" fill="${tone}"/>`;
  const mainX = tested ? textX : textX + 10;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${tested ? w : w + 10}" height="${H}" viewBox="0 0 ${tested ? w : w + 10} ${H}" role="img" aria-label="${esc(title)}"><title>${esc(title)}</title>
<rect x=".5" y=".5" width="${(tested ? w : w + 10) - 1}" height="${H - 1}" rx="10" fill="${theme.bg}" stroke="${accent && good ? accent : theme.line}" stroke-opacity="${accent && good ? '.55' : '1'}"/>
<g transform="translate(8 8) scale(.2)">${POLLY}</g>
<g ${font}>
<text x="${textX}" y="16" font-size="8.5" font-weight="700" letter-spacing="1.1" fill="${(good && accent) || theme.muted}">${esc(kicker)}</text>
${dot}<text x="${mainX}" y="30" font-size="12" font-weight="700" fill="${theme.ink}">${esc(main)}</text>
${check ? badgeCheck(w - 12 - tile - 24, 12.5, 15) : ''}
${tested ? `<rect x="${w - 12 - tile}" y="6" width="${tile}" height="${tile}" rx="7" fill="${tileFill}"/><text x="${w - 12 - tile / 2}" y="25.5" text-anchor="middle" font-size="16" font-weight="800" fill="#06110c">${esc(grade)}</text>` : ''}
</g></svg>`;
}
