# shelf

A CLI that keeps your AI-agent workflow (skills, agent protocols such as `CLAUDE.md` / `AGENTS.md`, docs and templates) in one git repo, the **shelf**, and installs, syncs and pushes it back from any project on any machine. Built mainly for AI agents (Claude Code, Codex) calling it through Bash; people can use it too.

```bash
npm i -g @jackss119/shelf
cd my-project
shelf init                  # set up the AI workflow (or restore it from the ledger)
shelf status                # what's new on the shelf, what you changed locally
shelf sync --merge --push   # pull updates, 3-way merge, push your edits; only conflicts need you
```

On first run the shelf repo is cloned to `~/.shelf/home` and pulled before every command. You never clone anything by hand. Requires Node 18+ and git.

## How it works

```
shelf repo (git)                     your project
├── skills/<pack>/<skill>/   ──►     ai/jaSkills/<skill>/      (.claude/skills, .agents/skills link here)
├── agents/claude/CLAUDE.md  ──►     ai/jaAgents/CLAUDE.md     + root CLAUDE.md (copy, gitignored)
├── agents/codex/AGENTS.md   ──►     ai/jaAgents/AGENTS.md     + root AGENTS.md (copy, gitignored)
├── docs/                    ──►     ai/JASKILL.md             (planted once, then owned by the project)
└── templates/ai/            ──►     ai/scripts/, ai/PROJECT.md, ai/TODO.md, .claude/settings.json, …
                                     .shelf.json               (ledger: what came from where, at which commit)
```

- **Template** (`templates/ai/template.json`): a recipe of which shelf items a project gets and where they land. `shelf template show ai` expands it for the current project. New items in the template reach every project on its next `sync`, with no CLI release needed.
- **Ledger** (`.shelf.json`, committed): records each item's source commit and content hash, so `sync` can tell "shelf updated", "you changed it" and "both changed" apart. It only changes when content changes. Don't edit it by hand.
- **Synced vs planted**: synced items (protocols, skills, scripts) follow the shelf. Planted items (`PROJECT.md`, `TODO.md`, `JASKILL.md`, hook configs) are written once and then belong to the project. For hook configs, later runs only add missing hooks.
- **Protocol source and copy**: `ai/jaAgents/CLAUDE.md` is the source. The root `CLAUDE.md` is a plain copy for the agent to read. Edits to the source flow to the copy automatically. Edits made only to the copy stop and wait for `--take-mirror`.
- Skills can declare folders they need (`metadata.shelf-scaffold` in `SKILL.md`), and `init` / `sync` create them.

## Commands

| Command | What it does |
|---|---|
| `shelf init [--agents claude,codex,kimi\|all] [--ai-dir <name>] [--template <name>]` | No ledger: set up from the template (default agents: claude + codex). Ledger present (new machine, clone or worktree): restore everything. Idempotent. |
| `shelf sync [--merge] [--push] [--dry-run]` | Install new template items, update untouched items, `--merge` items changed on both sides, `--push` your local edits. Also repairs links and copies. |
| `shelf status` | Read-only report (same as `sync --dry-run`) with suggested next commands. |
| `shelf diff <path> [--stat]` | 3-way view: what the shelf changed since your last pull, and what a push would change. |
| `shelf merge <path> [--take-mirror]` | 3-way merge an item changed on both sides; writes the result locally. |
| `shelf push <path> [--yes] [--force] [--force-secret] [--take-mirror]` | Update an existing shelf item. Without `--yes` it only lists the changes. |
| `shelf pull <path...> [--dest <dir>] [--force]` | Fetch items. `--force` overwrites local edits. |
| `shelf create <path> [--to <shelf-dir>] [--yes]` | Add a new item to the shelf (names are unique across the shelf). |
| `shelf forget <path...>` | Drop items from the ledger; local files stay. |
| `shelf template [ls \| show [<name>]]` | List templates, or show what one installs. |
| `shelf ls [shelf-path]` | List a shelf folder and what this project has installed. |
| `shelf` | Interactive shelf browser (for people, in a terminal). |
| `shelf agents [add <name>]` | Show or add agent targets (claude, codex, kimi). |
| `shelf adopt` | Move outside skills into `ai/jaSkills` and record them in the ledger. |
| `shelf home [--update]` | Show where the shelf lives; `--update` pulls now. |
| `shelf version` · `shelf help [cmd]` | Version, usage. `help --json` prints the command table. |

Paths can be shelf paths (`skills/_common/intj`, the `_` is optional) or local paths (`ai/jaSkills/intj/SKILL.md` acts on the whole item). `atk` is an alias for `shelf`.

## For agents

- When output isn't a terminal, every command prints one JSON object: `ok`, `command`, `exitCode`, `data.items[].state`, `next` (suggested commands), plus `error` / `warnings`. Force a format with `--json` / `--text` or `SHELF_OUTPUT`. Human-readable text is currently in Chinese.
- It never waits for input: anything needing confirmation exits 2, conflicts exit 3. Unknown flags are errors.

| Exit | Meaning |
|---|---|
| 0 | Success, nothing to do |
| 1 | Bad arguments, item not found, duplicate name, secret detected |
| 2 | Needs a decision: change list printed, pending items, diff found |
| 3 | Conflict: shelf changed since your pull, or merge conflicts |
| 4 | Commit or push failed (shelf rolled back) |

## Where the shelf comes from

First match wins: `SHELF_HOME` (path to a clone) → `~/.shelfrc` `{"home": "..."}` → managed clone at `~/.shelf/home`. Point it at another content repo with `SHELF_REMOTE=<git url>` or `~/.shelfrc` `{"remote": "..."}`. `SHELF_EPHEMERAL=1` uses a throwaway clone for writes.

## Development

```bash
cd packages/shelf
npm test   # node:test, no dependencies; each test uses a temporary bare repo as the shelf
```

## License

MIT
