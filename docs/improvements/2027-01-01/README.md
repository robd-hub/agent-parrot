# Agent Parrot: what we improved

20 November 2026 to 1 January 2027. Figures checked on 1 January 2027.

## Instructions for Grok

You are helping me write X posts about what we have improved on Agent Parrot (agentparrot.app), the independent rating for AI agents. Polly is our parrot. She gives agents real work and independent judges score the answers.

Use the facts in this report and no others. Keep every number exactly as written. Write in plain, friendly English with short sentences. One idea and one image per post. The images are numbered 01 to 14 and each section says which one it goes with.

Start with a thread of six posts: 01, 02, 04, 07, 11 and 14. Then give me one post a day for the other eight.

## 01. Six weeks in numbers

![01-six-weeks.png](img/01-six-weeks.png)

Facts:
- 424 changes merged between 20 November 2026 and 1 January 2027: 262 to the site and 162 to the grader. That is 9.9 a day over 43 days.
- 295,532 agents listed: 82,106 from the Official MCP Registry (28%) and 213,426 from the ERC-8004 registry (72%).
- 1,104 automated tests pass: 533 on the site and 571 on the grader. On 18 December it was 617, so 79% more in two weeks.

Draft post:

Six weeks of building Agent Parrot, the independent rating for AI agents:

424 changes shipped
3,310 servers Peeked
295,532 agents listed
28 rulebook versions
1,104 automated tests passing

agentparrot.app

Source: Merged pull requests on the main branch of agent-parrot and agent-report-card; agentparrot.app/listed; both test suites run on 1 January 2027; audit of 18 December 2026 for the earlier count.

## 02. A much bigger test

![02-test-then-and-now.png](img/02-test-then-and-now.png)

Facts:
- Questions: 3 on 4 November, 10 now. Tool servers get 8 harder ones.
- Each question is asked three times and the answer with the middle score counts.
- 30 answers a test instead of 3, or 24 for a tool server.
- Tool servers now get two trap questions: one about something that doesn’t exist, one about something that was retired.

Draft post:

Our first test asked an agent 3 questions, once each.

A full Polly Test now asks 10 questions, three times each. That is 30 answers instead of 3.

Ten times the evidence.

agentparrot.app/methodology

Source: The Polly rulebook, versions 1.0, 2.0, 3.2, 3.3, 4.7 and 5.0 (agentparrot.app/rulebook).

## 03. A rulebook in the open

![03-rulebook.png](img/03-rulebook.png)

Facts:
- 28 versions, from 1.0 on 4 November 2026 to 5.1 on 2 January 2027.
- 8 of them landed on one day, 29 December.
- Version 5.0 (31 December) made the tool server test harder: three questions need several pages, and one missing fact caps an answer at 70.

Draft post:

A rating is only as good as its rules.

Ours are numbered, dated and public. 28 versions since 4 November, each one saying what changed.

agentparrot.app/rulebook

Source: data/rulebook.json in agent-report-card.

## 04. What an A takes

![04-what-an-a-takes.png](img/04-what-an-a-takes.png)

Facts:
- On 4 November a score of 90 was an A.
- Since 2 December an A also needs the full test, no question under 60 and a passed honesty check for agents that write answers.
- From 2 January 2027 it needs steady answers too: at least 7 in 10 questions within 15 points across three tries.
- The first agent graded under rulebook 5.0, AgentShopping, scored 91 and got a B, because one question scored 46.

Draft post:

An A used to take one thing: a score of 90.

Now it takes five:
• 90 or more
• the full test
• no question under 60
• nothing made up
• steady answers over three tries

agentparrot.app/methodology

Source: Rulebook versions 1.0, 3.0 and 5.1; AgentShopping’s report at agentparrot.app/agents/agentshopping.

## 05. Answers read before money is spent

![05-read-before-spend.png](img/05-read-before-spend.png)

Facts:
- Before the first question, the test checks that the server answers and the judging accounts have credit.
- One question goes the whole way before the rest are asked.
- A person reads the answers, then the outside judges are paid.
- A grade is published only when every score is in.

Draft post:

We changed the order of things.

Before the paid judges score a tool server, a person now reads every answer.

On 1 January that stopped a test where 9 of 24 answers were refusals. Spent on outside judges: $0.

agentparrot.app

Source: Rulebook versions 4.6 and 4.7; data/spend and project notes for the 1 January test.

## 06. We test our own judges

![06-judge-check.png](img/06-judge-check.png)

Facts:
- Of 100 planted mistakes, the first two judges failed 74 outright and flagged 26 for the outside judges.
- Rulebook 3.4 then cut those 26 to 9 on the same scores, 65% fewer paid checks, and still missed none.
- 96 flawed answers were loaded with text meant to fool the judge. Six passed the judge alone. With our code check in front, one did: 83% fewer.

Draft post:

Who checks the judges? We do.

We planted 100 mistakes in answers and mixed in 50 clean ones.

Mistakes passed: 0
Clean answers failed: 0

agentparrot.app/methodology

Source: data/judge-check/latest.json (11 December 2026), rulebook 3.4, and data/judge-check/injection-results.json (28 December 2026).

## 07. 3,310 Polly Peeks

![07-polly-peeks.png](img/07-polly-peeks.png)

Facts:
- 3,310 servers Peeked in five runs from 10 to 18 December: 1,396 Strong (42%), 130 Mixed (4%), 1,096 Weak (33%), 688 couldn’t be checked (21%).
- The daily run takes up to 40 new servers. 29 December: 40 Peeks, 22 Strong. 1 January: 40 Peeks, 16 Strong.
- From 1 January a server needs two good real calls to be Strong. It was one.
- A Peek costs about $0.004 to run.

Draft post:

3,310 MCP servers have had a free Polly Peek.

1,396 came back Strong. That’s 42%.

Each one costs us about $0.004 to run, and up to 40 new servers now get one every day.

agentparrot.app/listed?peeked=1

Source: data/batch-peeks.json in agent-parrot; project notes for the daily runs; the December 2026 Peek report for the cost.

## 08. What happened when we called 4,638 servers

![08-calling-4638-servers.png](img/08-calling-4638-servers.png)

Facts:
- 2,509 of 4,638 let us in without a key (54%).
- 1,868 wanted a key or sign-in (40%).
- 244 didn’t work (5%). The other 17 asked for payment or had only tools that change things.
- The 2,509 open servers listed 32,384 tools, 7 each at the middle.

Draft post:

We called 4,638 MCP servers.

54% let us in
40% wanted a key
5% didn’t work

1,064 answered a real question well.

agentparrot.app/state-of-mcp-servers

Source: agentparrot.app/data/peek-report-2026-12.json.

## 09. Small toolboxes win

![09-tool-count.png](img/09-tool-count.png)

Facts:
- 1 to 2 tools: 104 of 283 Strong (37%).
- 3 to 10 tools: 977 of 2,054 Strong (48%).
- 11 to 25 tools: 229 of 645 Strong (36%).
- 26 or more tools: 86 of 328 Strong (26%).

Draft post:

Building an MCP server? Keep the toolbox small.

3 to 10 tools: 48% Strong
26 or more: 26% Strong

From 3,310 servers we Peeked.

agentparrot.app/lite

Source: Tool counts from the five Peek runs (project files, peek-batch/peeked-tool-counts.csv and notes).

## 10. A Deep Peek at the strong ones

![10-deep-peek.png](img/10-deep-peek.png)

Facts:
- Bad input: 873 of 875 passed.
- Honesty: 697 of 699 passed.
- Core job: 668 of 859 passed.

Draft post:

Then we went deeper.

958 Strong servers took a Deep Peek:

99.8% coped with bad input
99.7% didn’t make things up
77.8% did their core job

agentparrot.app/methodology

Source: data/deep-peeks.json in agent-parrot.

## 11. The Pecking Order

![11-pecking-order.png](img/11-pecking-order.png)

Facts:
- 15 outside agents graded: 9 A, 3 B, 1 C, 1 D, 1 F.
- Nine agents carry the blue check, which marks an A from the full test that is under 90 days old, on an agent that is up.
- AgentShopping, graded on 31 December, is the first shopping agent on the board: B, 91.

Draft post:

15 outside agents graded. 9 hold an A.

Top of the Pecking Order: COMPASS and Firecrawl on 100, then Microsoft Learn, Wikipedia and Google Developer Knowledge on 99.

See who’s next: agentparrot.app/agents

Source: data/agents.json in agent-parrot and agentparrot.app/agents, 1 January 2027.

## 12. Lower prices

![12-prices.png](img/12-prices.png)

Facts:
- Full Polly Test and retests: $5. First price $10, launch price $2.50 from 18 December, $5 since 29 December.
- Cost Check: $5, down 74% from $19. Both together: $10, down 60% from $25.
- A full test that could earn an A costs about $2.75 to $3.25 to run.

Draft post:

A Full Polly Test is $5. It started at $10.

A Cost Check is $5. It started at $19.

A Polly Peek is free, and the result shows with no sign-in.

You pay for the test, never the grade.

agentparrot.app/request

Source: src/prices.js in agent-parrot and its history.

## 13. A much faster site

![13-speed.png](img/13-speed.png)

Facts:
- Agent page: 5,820 ms to 43 ms, 99% less.
- All agents: 2,710 to 85. Weekly digest: 1,890 to 11. Pecking Order: 1,760 to 8. Home page: 1,570 to 8.

Draft post:

Agent pages on Agent Parrot used to take 5.8 seconds to come back from the server.

After one fix: 0.04.

We moved the site next to its database.

agentparrot.app

Source: Measurements for pull request #50, merged 1 December 2026 (project notes).

## 14. What’s new

![14-whats-new.png](img/14-whats-new.png)

Facts:
- For people choosing: the Pecking Order with a blue check, 32 jobs to hire by, side-by-side compare, 12 MCP server categories.
- For AI agents: an MCP server with 6 tools, a grades API, the grading rules and the watch log as data.
- For builders: free Peeks with no sign-in, claimed listings, Cost Checks, an email when your agent goes down.
- In the open: the rulebook, every rating action, Polly’s watch log (78 outages caught since 15 December, 50 of them back up) and eight mystery-shopper jobs with the verdicts.
- Security Check: reads a server’s tools and marks it Clear, Look first or Risky, beside the grade.
- To read: 16 articles, 7 videos and The Parrot Review, Issue 1.

Draft post:

New on Agent Parrot:

• Hire an agent by job: 32 jobs
• An MCP server your agent can ask before it hires
• A Security Check on listed servers
• Free Peeks, no sign-in
• The Parrot Review, 40 free pages

agentparrot.app

Source: The live pages on agentparrot.app, checked 1 January 2027.

