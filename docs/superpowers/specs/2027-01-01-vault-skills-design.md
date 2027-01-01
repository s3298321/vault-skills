# `vault-skills` — Design Specification

**Target repository:** `/Users/sergeikravtsov/Documents/dev/vault-skills` (`git@github.com:s3298321/vault-skills.git`)  
**Scope:** Project 1 of 3 in the vault / piframe decoupling architecture (followed by Project 2: `piframe-vault-extensions`, and Project 3: `piframe` project-first cleanup).
*(Amendment: default folder name updated from `planner/` to `organizer/` and `validate-planner.mjs` → `validate-organizer.mjs` to align with `piframe-vault-organizer`. Subsequent alignment fixed the organizer folder at `organizer/` (removing `--organizer-dir`), renamed `goals/` → `strategic-goals/` and `tacticals/` → `tactical-goals/`, standardized terminology on Strategic Goals and Tactical Goals, removed `activity.jsonl`, clarified `.vlock-private` as a default-private folder marker rather than a blanket ban on accessing non-`.vlock` files inside it, and updated `vault-remote-sync` to sync the vault by default — including `temp/`, custom folders, and encrypted `.vlock`/`.vlock-private`/`.vlock-vault` files — excluding top-level `local-*` folders, `.nosync` directories, unlisted root dotfiles, and `.vaultignore` patterns.)*

---

## 1. Intent & Why

A personal vault should be a **self-contained, harness-agnostic workspace** that any AI agent (Pi, Antigravity, Codex, Claude Code, or remote cloud agents reading Google Drive) can open and operate on at full parity — without depending on piframe, Pi extensions, or any hidden tool directory (`.pi/`, `.piframe/`).

Today, vault conventions are split across three incompatible places:
1. Folder conventions and remote-sync rules live manually in `main-vault/AGENTS.md`.
2. Personal planning data (`purposes`, `goals`, `tacticals`, `activity.jsonl`) and its spec live inside `.pi/piframe-extension-data/piframe-organizer/` and a Pi-only package skill tightly coupled to Pi CRUD tools.
3. Encryption rules and binary format live inside `piframe-private` (`.pifenc`, `.piflock-vault`, `.pifprivate`), leaving external agents with no standard specification explaining what encrypted files are or how to respect them.

`vault-skills` solves this by establishing the **Vault** as an independent, opinionated, open specification distributed as a standard `agentskills.io` / `npx skills` repository containing three cohesive skills:
1. **`vault-organizer`** — vault directory structure + file-backed personal planning system (`planner/`).
2. **`vault-lock`** — open, post-quantum, human-only file encryption format (`.vlock`) and strict agent hands-off rules.
3. **`vault-remote-sync`** — hardened two-way remote sync (`rclone bisync`) setup, scripts, ignore rules, and multi-agent collaboration hygiene.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **100% harness-agnostic:** Zero mentions of `piframe`, `pi`, Pi tool names, or `.pi/`/`.piframe/` inside any skill (`SKILL.md`, `references/`, `scripts/`, `assets/`).
- **Drop-in `agentskills.io` & `npx skills` compatibility:** Standard `skills/<skill-name>/SKILL.md` layout with valid frontmatter (`name` matching folder name, concise routing `description`) so users can install via `npx skills add s3298321/vault-skills` or copy into `<vault>/.agents/skills/`, and downstream projects (like `piframe-vault-extensions`) can cleanly vendor-sync copies.
- **Plain files as the source of truth:** Agents edit vault and planner files directly with standard file tools (`read`/`edit`/`write`/`grep`), aided by lightweight deterministic scripts only where automation genuinely prevents corruption or drift.
- **Zero external runtime dependencies:** All scripts use only Node.js built-ins (Node >= 20 ESM `.mjs`) or Python 3 stdlib (Python >= 3.10 `.py`, invoking the user's installed `rclone` binary for sync).
- **Strict human-only privacy boundary:** `vault-lock` teaches agents what `.vlock` files are and enforces that agents never decrypt, modify, delete, or ask for vault passwords — while explicitly allowing agents to read filenames/titles for context.

### Non-Goals
- Building or modifying `piframe-vault-organizer`, `piframe-vault-lock`, or `piframe` core (Projects 2 and 3).
- Writing a CLI CRUD wrapper for planner items (`create`/`update`/`move`) that replaces direct JSON editing.
- Shipping decryption/encryption CLI tools inside `skills/vault-lock/` (encryption/decryption belongs to dedicated human-facing apps, not agent skills).
- Migrating Sergei's live `main-vault` files on disk in this project (migration tooling for `.pifenc` → `.vlock` and `.pi/piframe-extension-data/piframe-organizer` → `planner/` belongs to Project 2 / dedicated migration step).

### Anti-Goals (Failure even if technically working)
- Any Pi-specific or piframe-specific terminology leaking into `vault-skills`.
- Any skill encouraging agents to bypass `.vlock` encryption, ask the user for their vault passphrase, or leak private folder contents into plaintext files.
- `vault-remote-sync` silently syncing private/locked files (`.vlock`, `.vlock-private`, `.vlock-vault`), `temp/`, secrets, or `.git/`, or auto-rebaselining after a filter scope change without human review.

---

## 3. Approaches Considered

| Approach | Summary | Tradeoffs |
|---|---|---|
| **A. Rich Spec Skills + Targeted Zero-Dep Scripts *(Selected)*** | `SKILL.md` + `references/` + targeted zero-dep scripts (`init-vault.mjs`, `validate-planner.mjs` in `vault-organizer`; generalized `vault-sync.py` + templates in `vault-remote-sync`; pure spec + guardrails with zero crypto scripts in `vault-lock`). | Direct JSON editing stays natural for all agents, deterministic validation catches schema/link/filename errors, and `rclone bisync` keeps battle-tested safety rails — with zero external dependencies. |
| **B. Pure Markdown & Templates Only** | Same 3 skills and reference specs, zero executable scripts anywhere. | Simplest maintenance and uniform for cloud-only agents, but loses deterministic planner validation and loses the hardened `rclone bisync` safety controller (symmetric marker exclusions, rebaseline guard, conflict detection). |
| **C. Unified Installable `vault` CLI** | Bundle a single installable CLI (`vault init`, `vault planner ...`, `vault sync ...`) used by all skills. | Automates filename/`activity.jsonl` bookkeeping, but adds an install step, heavier maintenance, and reintroduces a tool abstraction layer over plain JSON files. |

**Decision:** **Approach A** was selected.

---

## 4. Repository Structure

```text
vault-skills/
├── README.md
├── skills/
│   ├── vault-organizer/
│   │   ├── SKILL.md
│   │   ├── references/
│   │   │   └── schema.md
│   │   └── scripts/
│   │       ├── init-vault.mjs
│   │       └── validate-planner.mjs
│   ├── vault-lock/
│   │   ├── SKILL.md
│   │   └── references/
│   │       └── format.md
│   └── vault-remote-sync/
│       ├── SKILL.md
│       ├── scripts/
│       │   └── vault-sync.py
│       └── assets/
│           ├── vaultignore.template
│           ├── settings.example.json
│           └── launchagent.plist.template
└── tests/
    ├── skills-frontmatter.test.mjs
    ├── vault-organizer-scripts.test.mjs
    └── test_vault_sync.py
```

*(Note: `tests/` sits at the repo root, outside `skills/`, so `npx skills add` and vendored skill syncs only copy clean skill directories.)*

---

## 5. Detailed Design by Skill

### 5.1 Skill 1: `vault-organizer`

#### Purpose & Scope
Defines the opinionated vault directory model and the file-backed personal planning system (`planner/`), combining the workspace/knowledge/documents structure with the three-tier planning model (Purposes → Strategic Goals → Tacticals), Personal Kanban, chronological journals, actions, associations, and review cadences.

#### Frontmatter
- `name: vault-organizer`
- `description`: Clear routing description covering vault structure (`.kb/`, `documents/`, `temp/`, `workspace/`, `planner/`), project organization, creating/editing Purposes, Strategic Goals, and Tacticals, running reviews, and maintaining vault hygiene.

#### Opinionated Vault Root Layout
| Path | Role | Synced by default? |
|---|---|---|
| `AGENTS.md` | Vault overview: owner context, custom user folders (e.g., `journal/`), and vault-specific rules | Yes |
| `.agents/skills/` | Harness-agnostic skills installed into the vault | Yes |
| `.kb/` | General cross-project knowledge base (notes, references, durable knowledge not tied to one project) | Yes |
| `documents/` | Persistent reusable documents (administrative PDFs, contracts, records, statements) | Yes |
| `temp/` | Disposable temporary files, rough drafts, scratch material safe to lose | No |
| `workspace/` | Active projects, issues, and initiatives — 1 folder per topic (`<= 5` words, lowercase-hyphenated, e.g., `home-network-upgrade`). Each project keeps an `AGENTS.md` (premise, approach, objective) and optional `MEMORY.md` (long-running context). | Yes |
| `workspace/_archive/` | Completed, retired, or inactive project folders preserved for reference/context | Yes |
| `planner/` | Structured personal planning entities (`purposes/`, `goals/`, `tacticals/`, `activity.jsonl`) | Yes |

- **Custom folders:** Users may add any extra top-level folders (e.g., `journal/`) and document their purpose and privacy/sync expectations in root `AGENTS.md`.
- **Temporal awareness:** Always consider the user's message timestamp, current date, and file creation/modification timestamps when interpreting project context or planning horizons.
- **Planner root discovery (design call):** Standard location is `<vault>/planner/`. If a user documents a custom planner folder path in root `AGENTS.md`, agents follow that path.

#### Planner Conceptual Model (inside `SKILL.md`)
Carry over and refine the full conceptual model from the existing organizer workflow (stripped of all Pi/piframe tool references):
1. **Three Tiers:**
   - **Purpose (`planner/purposes/`):** Enduring life compass (*Why*, typically 2–4 active, no finish line, steered via journal).
   - **Strategic Goal (`planner/goals/`):** Concrete, measurable medium/long-term commitment (1–12 months, nested under a `purposeId` or `null`), with `definition`, verifiable `result`, `targetDate`, `status` (`active` | `archived`), WIP discipline (2–4 active), and Premortem / WOOP risk anticipation.
   - **Tactical (`planner/tacticals/`):** Short-horizon concrete deliverable or recurring practice (`strategicGoalId` or standalone `null`), with `objective`, `result`, `targetDate`, Kanban `state`, `status` (`active` | `archived`), `associations`, `actions`, and `journal`.
2. **Kanban States:** `requires_action`, `action_planned`, `requires_routine`, `waiting`, `benched`, `done` — with explicit flow rules, WIP discipline, and urgency semantics for `actions[].dueAt`.
3. **Journaling:** Chronological append-preferred steering/decision log on every Purpose, Strategic Goal, and Tactical.
4. **Associations:** Attached *to* Tacticals (`source: "filesystem"` referencing vault-relative paths such as `workspace/my-project` or `documents/contract.pdf`, plus extensible `source` strings for external tools). Files stay organized naturally in the vault; never scatter planner metadata inside `workspace/` or `documents/`.
5. **Review Cadences & Anti-Patterns:** Daily check-in, Weekly review, Monthly/Quarterly reset, and coaching anti-patterns (vague goals, disguised projects, orphaned goals, excessive WIP, unanchored routines, over-planning).
6. **Direct File Editing Workflow & Concurrency:**
   - Read target JSON before editing; preserve unknown/extra fields if any; update `updatedAt` (ISO-8601 UTC) on every mutation; rename the file if `title` changes so `<safe-title>--<id>.json` stays aligned.
   - Archiving (`status: "archived"`) is independent and non-cascading across Purposes, Strategic Goals, and Tacticals.
   - Deleting a Strategic Goal sets `strategicGoalId: null` on its non-locked Tacticals. Deleting a Purpose deletes its non-locked child Goals (and unlinks their Tacticals), and **must be refused** whenever **any** locked `.json.vlock` file exists in `planner/goals/` (because agents cannot inspect `.vlock` contents to know which Purpose a locked Goal belongs to).
   - `activity.jsonl` (optional append-only log): Agents *may* append a matching JSONL entry (`actor: "agent"`) on non-locked mutations; **never** write locked (`.vlock`) item data to `activity.jsonl`. *(Design call: appending to `activity.jsonl` is recommended for local/shell agents and documented in `references/schema.md`, while `validate-planner.mjs` treats `activity.jsonl` as optional so manual/cloud edits don't fail validation if an entry is omitted.)*
   - Locked items (`<safe-title>--<id>.json.vlock`): Follow `vault-lock` rules — reading `<safe-title>` and `<id>` from the filename to understand hierarchy/parent names is allowed; reading, modifying, overwriting, or deleting the `.vlock` file is strictly forbidden.
   - After batch or structural edits (when shell access is available), run `node <skill-dir>/scripts/validate-planner.mjs <vault-path>`.

#### Authoritative Data Specification (`references/schema.md`)
Document exact, machine-checkable rules matching the existing Organizer data format (so existing files and Project 2's `piframe-vault-organizer` are 100% compatible):
- **Filename format:** `<safe-title>--<id>.json` (or `<safe-title>--<id>.json.vlock` for locked items).
  - Split on the **last** `--` before `.json` / `.json.vlock`.
  - `<safe-title>`: replace `/`, `\`, control chars `\x00-\x1f`, `:`, `*`, `?`, `"`, `<`, `>`, `|` with spaces; collapse whitespace to single space; strip leading `.`/whitespace; truncate to 80 chars; strip trailing `.`/whitespace; fallback `"untitled"`.
  - `<id>`: matches `^[A-Za-z0-9][A-Za-z0-9._-]*$`, length 1–128, must NOT contain `..` or `--`. Recommended generation: UUIDv4 or compact prefixed slug/random ID (e.g. `pur_<8hex>`, `gol_<8hex>`, `tac_<8hex>` — note UUIDv4 is valid because hyphens are single `-`, never `--`).
- **Timestamps & Dates:**
  - `createdAt`, `updatedAt`, `timestamp`, `addedAt`: ISO-8601 UTC string (e.g. `2027-01-01T12:00:00.000Z`).
  - `targetDate`: `null` or `YYYY-MM-DD`.
  - `actions[].dueAt`: `null`, `YYYY-MM-DD`, or local datetime `YYYY-MM-DDTHH:mm`.
- **Entity Schemas:**
  - **Purpose (`planner/purposes/`):** `{ id, title, definition, status: "active"|"archived", journal: JournalEntry[], private: boolean, createdAt, updatedAt }`
  - **Strategic Goal (`planner/goals/`):** `{ id, purposeId: string|null, title, definition, result, targetDate: string|null, status: "active"|"archived", journal: JournalEntry[], private: boolean, createdAt, updatedAt }`
  - **Tactical (`planner/tacticals/`):** `{ id, strategicGoalId: string|null, title, objective, result, targetDate: string|null, state: TacticalState, status: "active"|"archived", associations: TacticalAssociation[], actions: TacticalAction[], journal: JournalEntry[], private: boolean, createdAt, updatedAt }`
  - **Sub-objects:**
    - `JournalEntry`: `{ id, timestamp, text, updatedAt? }`
    - `TacticalAction`: `{ id, label, dueAt: string|null, status: "planned"|"done"|"cancelled", createdAt, updatedAt }`
    - `TacticalAssociation`: `{ id, source, kind, name, reference, addedAt }`
  - **`activity.jsonl` (`planner/activity.jsonl`):** One JSON object per line: `{ id, timestamp, actor: "user"|"agent", action, entityType: "purpose"|"goal"|"tactical", entityId, entityTitle, summary, changes?: [{ field, from, to }], details?: Record<string, unknown> }`, with the 18 canonical action enums (`created`, `updated`, `archived`, `unarchived`, `state_changed`, `target_date_added`, `target_date_changed`, `target_date_removed`, `reparented`, `deleted`, `journal_added`, `journal_updated`, `journal_deleted`, `association_added`, `association_removed`, `action_added`, `action_updated`, `action_deleted`).

#### Scripts in `vault-organizer`
1. **`scripts/init-vault.mjs`:**
   - Usage: `node init-vault.mjs <vault-dir> [--planner-dir planner]`
   - Idempotently creates `.kb/`, `documents/`, `temp/`, `workspace/`, `workspace/_archive/`, `<planner-dir>/{purposes,goals,tacticals}/`, and a starter `AGENTS.md` (only if `AGENTS.md` does not already exist).
   - Never overwrites or deletes existing files; prints a concise summary of created vs already-present paths.
2. **`scripts/validate-planner.mjs`:**
   - Usage: `node validate-planner.mjs <vault-dir> [--planner-dir planner] [--json]`
   - Scans `<planner-dir>/{purposes,goals,tacticals}/`:
     - Parses `.json.vlock` filenames *only* to collect known locked IDs (never opens or reads `.vlock` file contents!).
     - Validates every `.json` file against the schema: JSON syntax, required fields & types, enum values, date/timestamp formats, ID validity & uniqueness across collection, filename `<safe-title>--<id>.json` matching `entity.id` (error if ID mismatches; warning if title segment drifted from `sanitizeFilenameTitle(entity.title)`), and parent referential integrity (`goal.purposeId` exists among plaintext or locked purposes; `tactical.strategicGoalId` exists among plaintext or locked goals).
     - Optionally validates `activity.jsonl` lines if present (syntax + required fields).
   - Exits `0` if zero errors (warnings allowed), exits `1` on errors.

---

### 5.2 Skill 2: `vault-lock`

#### Purpose & Scope
Establishes `.vlock` as a vendor-neutral, post-quantum encryption specification for human-only private files in a vault, and enforces strict agent respect for locked files and private folders.

#### Frontmatter
- `name: vault-lock`
- `description`: Clear routing description triggering whenever an agent encounters `.vlock` files, `.vlock-vault`, `.vlock-private` folders, or private/encrypted vault content.

#### Agent Rules (inside `SKILL.md`)
- **What these files are:**
  - `.vlock-vault` (at vault root): Password-wrapped 256-bit Vault Master Key header.
  - `.vlock-private` (inside a folder): Marker declaring that the folder and its contents are private.
  - `<filename>.vlock`: Encrypted file envelope whose contents are human-only.
- **Why they exist:** To keep sensitive personal content (e.g., private journals, private planner items, sensitive records) strictly encrypted at rest so they can be viewed and edited **only by the human** inside a dedicated local decryption app — never by AI agents.
- **Strict rules for agents:**
  1. **NEVER** attempt to decrypt, parse ciphertext bytes, brute-force, or read the contents of any `.vlock` file — or read the contents of *any* file (including stray non-`.vlock` files) inside a directory whose path or ancestor contains `.vlock-private`.
  2. **NEVER** ask the user for their vault password/passphrase or attempt to locate/store it.
  3. **NEVER** modify, overwrite, rename, move, or delete `.vlock`, `.vlock-vault`, or `.vlock-private` files, or create/modify/delete files inside a `.vlock-private` subtree.
  4. **NEVER** write unencrypted copies, summaries, or temporary drafts of private material into or out of a `.vlock-private` folder.
  5. **Reading filenames and titles IS allowed:** Filenames (e.g. `My Private Goal--gol_123.json.vlock`, or folder/file names inside a private directory) are intentionally unencrypted metadata so agents can understand vault structure and hierarchy without accessing private contents.
  6. If the user asks to view, edit, or delete a locked file, explain plainly that it is locked for human-only access and must be opened in their local vault-lock application.

#### Open Format Specification (`references/format.md`)
Complete, self-contained, byte-for-byte specification (de-branded from `piframe-private` so `piframe-vault-lock` and any third-party tool implement the exact same spec):
- **Crypto stack (NIST CNSA 2.0 symmetric/KDF, zero RSA/ECC):**
  - Password KDF: `scrypt` (`N = 131072`, `r = 8`, `p = 1`, `dkLen = 32`, random 32-byte salt; valid bounds: `N` power of 2 in `[1024, 1048576]`, `r` in `[1, 32]`, `p` in `[1, 8]`, `dkLen = 32`).
  - Master key wrap: `AES-256-GCM` wrapping a random 32-byte Vault Master Key (VMK), 12-byte IV, 16-byte tag, AAD = UTF-8 `"vlock-vault:v1:scrypt:<N>:<r>:<p>:<saltBase64>"`.
  - Per-file key derivation: `HKDF-SHA-512(ikm = VMK, salt = random 32-byte per-file salt, info = "vlock:file:v1", length = 32)`.
  - Per-file encryption: `AES-256-GCM` with fresh 12-byte IV, 16-byte tag, and `AAD = headerAad` (`[magic || uint32BE(headerLen) || headerBytes]`) — no external path/extra AAD is bound, so `.vlock` files remain renameable and movable without re-encryption.
- **`.vlock-vault` JSON format:**
  ```json
  {
    "format": "vlock-vault",
    "version": 1,
    "kdf": { "alg": "scrypt", "N": 131072, "r": 8, "p": 1, "dkLen": 32, "salt": "<base64 32B>" },
    "keyWrap": { "alg": "aes-256-gcm", "iv": "<base64 12B>", "ciphertext": "<base64 32B>", "tag": "<base64 16B>" }
  }
  ```
- **`.vlock-private` JSON format & inheritance semantics:**
  ```json
  { "format": "vlock-folder", "version": 1 }
  ```
  - **Recursive semantics:** A `.vlock-private` marker applies recursively to its directory and all descendant subdirectories (for agents, sync exclusion, and compliant apps). Compliant apps should also place `.vlock-private` in nested subdirectories they create inside a private folder so individual subfolders remain self-describing if inspected standalone.
- **`<filename>.vlock` binary envelope (0% base64 payload bloat):**
  - Bytes `[0..7]`: 8-byte magic `"VLOCK\x00\x00\x01"` (`56 4C 4F 43 4B 00 00 01`)
  - Bytes `[8..11]`: `uint32BE headerLen` (`1 <= headerLen <= 65536`)
  - Bytes `[12..12+L)`: UTF-8 JSON `{ "v": 1, "alg": "aes-256-gcm", "hkdf": "sha512", "salt": "<base64 32B>", "iv": "<base64 12B>" }`
  - Bytes `[12+L..28+L)`: 16-byte GCM authentication tag
  - Bytes `[28+L..EOF)`: raw ciphertext (`len == plaintext len`)
- **Security invariants for compliant implementations:** Decrypt only in memory; zero key buffers (`KEK`, `DEK`, `VMK` on lock/exit); atomic temp-file-and-rename writes; canonical path + symlink escape checks.
- **No decryption scripts in `skills/vault-lock/`:** Enforces that the skill never hands agents a decryption trigger.

---

### 5.3 Skill 3: `vault-remote-sync`

#### Purpose & Scope
Provides a safe, repeatable two-way remote sync setup (`rclone bisync`) for sharing a vault with cloud storage (e.g., Google Drive) and remote agents, along with `.vaultignore` hygiene and multi-agent concurrent editing rules.

#### Frontmatter
- `name: vault-remote-sync`
- `description`: Clear routing description covering setting up or operating two-way remote vault sync (`rclone bisync`), `.vaultignore` / `.nosync` rules, conflict resolution, and remote-agent upload/handoff hygiene.

#### Guide & Collaboration Rules (inside `SKILL.md`)
1. **Default Sync Scope:**
   - Synced roots by default: `AGENTS.md`, `.agents/skills/`, `.kb/`, `documents/`, `workspace/` (including `_archive/`), and `planner/`.
   - **Excluded by default:** Because `vault-sync.py` uses an explicit root allowlist ending in `- **`, unlisted vault-root directories (`temp/`, local agent/editor config folders, private folders like `journal/`) are excluded automatically. Within synced roots, `.vlock-private` folders (compiled symmetrically!), `*.vlock*`, `.vlock-vault*`, `.nosync` folders, symlinks, `.git/`, credentials/secrets, dependencies, and build outputs are excluded via `.vaultignore` and fixed rules.
2. **Setup Procedure (macOS & Linux):**
   - Prerequisites (`rclone`, Python 3.10+).
   - Copy `assets/vaultignore.template` → `<vault>/.vaultignore`.
   - Create state directory (default: `~/Library/Application Support/vault-sync` on macOS, `~/.local/share/vault-sync` on Linux; overridable via `--state-dir` or `VAULT_SYNC_STATE_DIR`) and `settings.json` from `assets/settings.example.json`.
   - Install `scripts/vault-sync.py` (e.g. `~/.local/bin/vault-sync` or run directly).
   - Configure the `rclone` remote into the isolated config file (`<state-dir>/rclone.conf` by default, or `rclone_config` from `settings.json` — works with any `rclone` backend such as Google Drive, Dropbox, OneDrive, S3, SFTP, WebDAV; `SKILL.md` shows Google Drive as the primary walkthrough), run `vault-sync preview`, review `preview.txt`, run `vault-sync start` (interactive confirmation + access check marker `.vault-check-*` + initial baseline), and then optionally enable periodic sync (`vault-sync enable` on macOS using `assets/launchagent.plist.template`, or systemd/cron on Linux).
3. **Daily Operations & Safety Rules:**
   - Commands: `preview`, `start`, `status`, `now`, `dry-run`, `conflicts`, `pause`, `resume`, `rebaseline`, `enable`, `disable`, `notify-test` (if a notifier command is configured).
   - **Scope-change guard:** Editing `.vaultignore` or adding `.nosync`/`.vlock-private` changes `effective.rules` vs `active.rules`, blocking normal sync until the user reviews `preview` and explicitly runs `rebaseline`. Never rebaseline or delete remote copies without human approval.
   - **Remote-agent hygiene:** Work in scratch outside the vault; upload only intended deliverables/source/docs (never `node_modules/`, `.venv/`, build output, secrets, `.vaultignore`, or `.nosync`); refresh before saving; update existing cloud files by ID rather than creating duplicates; keep native formats (`.md`, `.json`, `.xlsx`, etc. — avoid cloud-native Docs/Sheets which do not sync); flag `.conflict*` copies for human review; never remove `.vault-check-*` markers.

#### Generalized `scripts/vault-sync.py`
Parameterized, stdlib-only Python 3.10+ (`#!/usr/bin/env python3`) adaptation of Sergei's existing `/Users/sergeikravtsov/.local/bin/vault-sync`, removing all machine-specific and single-backend hardcoding:
- **Settings schema (`settings.json`):**
  ```json
  {
    "vault": "/path/to/vault",
    "remote": "vaultdrive:",
    "remote_path": "my-vault",
    "backup_path": "my-vault-versions",
    "rclone_config": null,
    "roots": ["workspace", "documents", ".kb", "planner", ".agents/skills"],
    "marker": ".vault-check-xxxxxxxx",
    "rclone": "rclone",
    "max_delete": 10,
    "extra_excluded_paths": [],
    "extra_bisync_args": [],
    "launchagent_label": "com.vault-sync.default",
    "notifier_cmd": null
  }
  ```
- **Key improvements over the Mac-local prototype:**
  - **Backend-agnostic `rclone` support:** Uses `<state-dir>/rclone.conf` by default (overridable via `rclone_config` in `settings.json`). `start()` verifies that `remote` exists in that config (printing the `rclone --config <cfg> config` command if missing rather than hardcoding Google Drive OAuth creation). When the configured remote's backend type is `drive` (detected via `rclone config dump`), `bisync()` automatically appends `--drive-skip-gdocs`, `--drive-skip-shortcuts`, `--drive-use-trash`; users can pass any backend-specific flags via `extra_bisync_args`.
  - **Decoupled scheduling:** `start()` performs the reviewed initial baseline and exits without auto-bootstrapping macOS `launchctl`; periodic sync is explicitly enabled/disabled via `enable`/`disable` (macOS LaunchAgent) or cron/systemd on Linux.
  - Supports `--state-dir <path>` and `VAULT_SYNC_STATE_DIR` env var so one user can sync multiple vaults independently.
  - Private folder markers are `{'.nosync', '.vlock-private'}` (compiled into symmetric `- /<rel>` and `- /<rel>/` filter rules so bisync never sees one-sided marker exclusions).
  - Supports nested roots such as `.agents/skills` cleanly in `rules()` and `inventory()`, strictly verifying that every root configured in `settings.json` exists as a non-symlink directory (so a partially mounted or corrupted vault never triggers deletions).
  - **Optional `notifier_cmd` contract:** If `null`/omitted, notifications are skipped cleanly. If set to an executable path string, `status` probes `<notifier_cmd> --status` and `notify()` invokes `<notifier_cmd> <kind> <title> <message>` (matching existing `VaultSyncNotify` and trivial to wrap around `osascript`/`notify-send`).
  - macOS `launchctl` `enable`/`disable` gracefully reports unsupported on non-macOS systems and points to cron/systemd in `SKILL.md`.
  - Preserves every hardening invariant from the original script: `os.umask(0o077)`, `fcntl.flock`, stripping `RCLONE_*` env vars, `--check-access`, `--compare size,modtime,checksum`, `--conflict-resolve none`, `--conflict-loser num`, `--max-delete`, `--recover --resilient`, `--backup-dir1`/`--backup-dir2`, isolated temp scratch dir for `--dry-run`, atomic `save()`, and `active.rules` vs `effective.rules` drift guard.

#### Templates in `assets/`
- `assets/vaultignore.template`: Clean starter `.vaultignore` (updated with `- *.vlock*`, `- .vlock-private`, `- .vlock-vault*`, VCS, build outputs, caches, credentials, OS leftovers — zero harness-specific folder names, since vault-root tool folders are excluded automatically by `vault-sync.py`'s `- **` root allowlist).
- `assets/settings.example.json`: Documented example settings file.
- `assets/launchagent.plist.template`: Parameterized macOS LaunchAgent plist template (5-minute interval).

---

## 6. Verification & Automated Tests

Root `tests/` directory (excluded from `skills/`):
1. **`tests/skills-frontmatter.test.mjs`** (`node --test`):
   - Validates every `skills/*/SKILL.md` conforms to `agentskills.io` frontmatter rules (`name` matches directory name, lowercase/hyphen regex, `<= 64` chars; `description` non-empty `<= 1024` chars).
   - Asserts **zero** occurrences of forbidden harness-coupling terms (`piframe`, `pifenc`, `piflock`, `pifprivate`, `organizer_create_`, `organizer_list`, `.pi/`, `.piframe/`) across all files under `skills/` (zero exceptions needed!).
2. **`tests/vault-organizer-scripts.test.mjs`** (`node --test`):
   - Tests `init-vault.mjs` on an empty temp dir (creates all directories + starter `AGENTS.md`) and re-run idempotency (does not overwrite modified `AGENTS.md` or existing files).
   - Tests `validate-planner.mjs` across valid planner fixtures, malformed JSON, invalid enums/dates/IDs, duplicate IDs, broken `purposeId`/`strategicGoalId`, filename-vs-ID mismatch, title drift warning, valid `activity.jsonl` vs malformed `activity.jsonl`, and **critical privacy test**: verifies `.json.vlock` files (even containing random binary bytes) are accepted as valid parent targets by filename without ever reading their contents.
3. **`tests/test_vault_sync.py`** (`python3 -m unittest`):
   - Unit tests `vault-sync.py` rule compilation (`rules()`): default roots including `.kb`, `planner`, `.agents/skills`; symmetric exclusion of `.nosync` and `.vlock-private` folders; symlink exclusion; refusal when vault root has `.vlock-private`/`.nosync` or missing/symlinked `AGENTS.md`; refusal on non-`- ` lines in `.vaultignore`; refusal on missing configured root; `--state-dir` resolution; dry-run/conflict path parsing with mocked `rclone`.

---

## 7. Explicit Design Calls & Items Left to Builder

### Calls Made in This Design (for human verification)
1. **Binary magic bytes & AAD for `.vlock`:** 8-byte `"VLOCK\x00\x00\x01"` (`56 4C 4F 43 4B 00 00 01`), HKDF info `"vlock:file:v1"`, JSON formats `"vlock-vault"` and `"vlock-folder"`, AAD prefix `"vlock-vault:v1:scrypt:..."`, and per-file `AAD = headerAad` only (no path binding, preserving renameability).
2. **`.vlock-private` recursive protection:** Applies recursively to subdirectories; `vault-lock/SKILL.md` forbids agents from reading *any* file content (including stray non-`.vlock` files) inside a `.vlock-private` subtree, while allowing filenames/titles.
3. **Purpose deletion guardrail:** Agents refuse deleting a Purpose whenever *any* `.json.vlock` file exists in `planner/goals/` (matching current Organizer safety, since locked goal parent IDs are unreadable).
4. **Planner `activity.jsonl`:** Optional append-only log documented in `references/schema.md` (`validate-planner.mjs` validates it when present, passes when absent).
5. **Backend-agnostic `vault-sync.py` & decoupled scheduling:** Uses isolated `<state-dir>/rclone.conf` (overridable via `rclone_config`), auto-applies `--drive-*` flags only when the remote type is `drive`, leaves periodic scheduling strictly to `enable` rather than auto-enabling inside `start()`, requires every configured root in `settings.json` to exist as a non-symlink directory, and defines `notifier_cmd` as `<cmd> <kind> <title> <message>` + `<cmd> --status`.
6. **Zero harness names in `vaultignore.template`:** Since `vault-sync.py` already enforces an explicit root allowlist ending in `- **`, vault-root tool dirs are excluded automatically — so `skills/` stays 100% free of `piframe`, `.pi/`, or `.piframe/`. `.vlock*`, `.vlock-private`, `.vlock-vault*`, and `temp/` remain excluded by default.

### Left to the Builder
- Exact prose organization and examples inside each `SKILL.md` and `README.md`.
- Exact CLI flag parsing and formatted terminal output of `init-vault.mjs`, `validate-planner.mjs`, and `vault-sync.py`.
- Exact test fixture construction and helper utilities in `tests/`.
