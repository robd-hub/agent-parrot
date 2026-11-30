# AGENTS.md

For Google Antigravity, Codex and any other coding agent that looks for this file.

Read these two files before you start. They are the source of truth; this file only points to them.

- `CLAUDE.md`: the rules. Stack, commands, file map, conventions, brand rules. Despite the name, it applies to every agent.
- `HANDOVER.md`: where things stand. What is live, what is merged, what is open and what is waiting on Rob.

The short version: never merge or push to `main` (Rob merges every PR himself), never put secrets in the repo,
a PR or chat, never edit `data/agents.json` by hand, and use branches named `antigravity/<something>`
(or `claude/<something>` from Claude Code). Update `HANDOVER.md` when something it describes changes.
