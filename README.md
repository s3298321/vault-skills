# vault-skills

A standalone, harness-agnostic ensemble of [Agent Skills](https://agentskills.io/specification) for structuring, protecting, and syncing a personal **Vault** — designed to work identically across any AI agent (Antigravity, Codex, Claude Code, Pi, Cursor, or cloud/remote agents) with zero vendor lock-in.

## Skills Included

| Skill | What it provides |
| --- | --- |
| [`vault-organizer`](skills/vault-organizer/SKILL.md) | Opinionated vault folder layout (`.kb/`, `documents/`, `temp/`, `workspace/`, `organizer/`), three-tier personal planning model (Purposes → Strategic Goals → Tacticals), Kanban flow, review cadences, authoritative JSON schemas (`references/schema.md`), and zero-dep `init-vault.mjs` / `validate-organizer.mjs` scripts. |
| [`vault-lock`](skills/vault-lock/SKILL.md) | Human-only privacy boundary rules for `.vlock`, `.vlock-vault`, and `.vlock-private` files (agents never decrypt/modify/delete or ask for passwords; filenames/titles remain readable) plus the open post-quantum Vault Lock v1 binary specification (`references/format.md`). |
| [`vault-remote-sync`](skills/vault-remote-sync/SKILL.md) | Hardened, backend-agnostic two-way `rclone bisync` controller (`scripts/vault-sync.py`), `.vaultignore` / `settings.json` / LaunchAgent templates (`assets/`), and multi-agent concurrent editing hygiene. |

## Installation

### Project / Vault Install (Recommended for Multi-Agent Parity)

Install into your vault's `.agents/skills/` directory using [`npx skills`](https://agentskills.io):

```bash
npx skills add s3298321/vault-skills
```

Or copy the skill directories directly into `<your-vault>/.agents/skills/`:

```bash
mkdir -p /path/to/your/vault/.agents/skills
cp -R skills/vault-organizer skills/vault-lock skills/vault-remote-sync /path/to/your/vault/.agents/skills/
```

## Quickstart

Initialize a fresh vault directory idempotently:

```bash
node skills/vault-organizer/scripts/init-vault.mjs /path/to/your/vault
```

Validate organizer JSON integrity, parent links, filename alignment, and optional `activity.jsonl`:

```bash
node skills/vault-organizer/scripts/validate-organizer.mjs /path/to/your/vault --json
```

See [`skills/vault-remote-sync/SKILL.md`](skills/vault-remote-sync/SKILL.md) to configure two-way `rclone bisync` synchronization.

## Running Tests

Requires Node.js `>= 20` and Python `>= 3.10` (zero external dependencies):

```bash
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -v
```
