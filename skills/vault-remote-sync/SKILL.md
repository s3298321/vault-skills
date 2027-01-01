---
name: vault-remote-sync
description: Setup, operation, ignore-rule maintenance, and multi-agent collaboration hygiene for two-way remote vault synchronization via rclone bisync. Load this skill whenever setting up remote sync for a vault, updating .vaultignore or .nosync rules, checking sync status or conflicts, rebaselining, or collaborating across local and remote/cloud copies of a vault.
---

# Vault Remote Sync — Two-Way `rclone bisync` & Collaboration Guide

Use this skill to configure and operate safe, two-way synchronization between a local vault and any `rclone`-supported remote (such as Google Drive, Dropbox, OneDrive, S3, SFTP, or WebDAV), and to follow shared-vault hygiene when multiple local and cloud agents work on the same vault.

---

## 1. Sync Scope & Safety Model

`scripts/vault-sync.py` uses an **explicit root allowlist** ending in `- **`, combined with `.vaultignore` and symmetric exclusion of private/local markers:

- **Synced by default (`roots` in `settings.json`):** `AGENTS.md`, `.agents/skills/`, `.kb/`, `documents/`, `workspace/` (including `_archive/`), and `organizer/`.
- **Excluded automatically:**
  - Unlisted vault-root directories (`temp/`, private top-level folders such as `journal/`, local editor/agent config directories).
  - Any directory containing `.nosync` or `.vlock-private` (compiled symmetrically into `- /<rel>` and `- /<rel>/` so bisync never sees one-sided exclusions).
  - All symlinks, `.git/`, `*.vlock*`, `.vlock-vault*`, `.vlock-private`, credentials, build outputs, and dependency caches listed in `.vaultignore`.
- **Hardening invariants:**
  - Every root listed in `settings.json` MUST exist as a non-symlink directory (prevents accidental deletions on unmounted or corrupted disks).
  - Uses `--check-access` with a `.vault-check-*` marker file, `--compare size,modtime,checksum`, `--conflict-resolve none`, `--conflict-loser num`, `--max-delete` guard, and versioned backup directories on both sides.
  - **Scope-change guard:** Any change to `.vaultignore`, `.nosync`, or `.vlock-private` alters `effective.rules` vs `active.rules` and blocks routine sync until the human reviews `preview` and explicitly runs `rebaseline`.

---

## 2. Initial Setup (macOS & Linux)

1. **Install prerequisites:** `rclone` and Python 3.10+.
2. **Add `.vaultignore` to the vault root:** Copy `assets/vaultignore.template` to `<vault>/.vaultignore`.
3. **Create the state directory and `settings.json`:**
   - Default state dir: `~/Library/Application Support/vault-sync` (macOS) or `~/.local/share/vault-sync` (Linux). Override anytime with `--state-dir <dir>` or `VAULT_SYNC_STATE_DIR` (useful when syncing multiple vaults).
   - Copy `assets/settings.example.json` to `<state-dir>/settings.json` and fill in `vault`, `remote`, `remote_path`, `backup_path`, `roots` (omit any root your vault does not use), and a unique `marker` (e.g. `.vault-check-<random-hex>`). For scheduled runs (`launchd` / `cron`), set `"rclone"` to the absolute binary path returned by `which rclone` (e.g. `/opt/homebrew/bin/rclone`), because background schedulers use a minimal `PATH`.
4. **Install `vault-sync.py`:** Copy or symlink `scripts/vault-sync.py` to `~/.local/bin/vault-sync` (`chmod +x`), or run it directly with `python3 scripts/vault-sync.py`.
5. **Configure the isolated `rclone` remote:**
   ```bash
   rclone --config "<state-dir>/rclone.conf" config
   ```
   - For **Google Drive**, create a `drive` remote with full `drive` scope (so files written by remote/cloud agents are visible). `vault-sync.py` automatically detects `drive` remotes and adds `--drive-skip-gdocs`, `--drive-skip-shortcuts`, and `--drive-use-trash`.
   - For **other backends** (SFTP, S3, Dropbox, OneDrive, WebDAV), configure the corresponding remote type and optionally add backend flags in `extra_bisync_args`.
6. **Preview and initialize baseline:**
   ```bash
   vault-sync preview
   # Review <state-dir>/preview.txt carefully
   vault-sync start
   ```
   `start` writes the access-check marker, requires interactive `Type YES: ` confirmation, and performs the initial `--resync --immutable` baseline without auto-starting a background schedule.
7. **Optional periodic scheduling:**
   - **macOS:** Copy `assets/launchagent.plist.template` to `<state-dir>/agent.plist`, replace `__LABEL__`, `__PYTHON__`, `__SCRIPT__`, and `__STATE_DIR__`, then run `vault-sync enable`.
   - **Linux:** Schedule `python3 /path/to/vault-sync.py --state-dir "<state-dir>" tick` every 5 minutes via `cron` or a `systemd --user` timer.

---

## 3. Daily Commands

| Command | Purpose |
| --- | --- |
| `vault-sync preview` | Recompile rules and print file/size inventory + `<state-dir>/preview.txt`. |
| `vault-sync start` | First-time interactive baseline initialization. |
| `vault-sync status` | Show local/remote pairing, pause state, last run timestamps, failures, and conflict count. |
| `vault-sync now` | Run an immediate sync cycle. |
| `vault-sync dry-run` | Test sync against an isolated scratch copy of the bisync workdir (never mutates live state). |
| `vault-sync conflicts` | List any `.conflict*` copies inside the active sync scope. |
| `vault-sync pause` / `resume` | Pause or resume automatic and manual syncs. |
| `vault-sync rebaseline` | Review and rebuild baseline after intentional `.vaultignore`/marker scope changes (requires human approval). |
| `vault-sync enable` / `disable` | Enable or disable the macOS LaunchAgent. |
| `vault-sync notify-test` | Test optional `notifier_cmd` (`<cmd> <kind> <title> <message>` + `<cmd> --status`). |

---

## 4. Shared-Vault & Remote-Agent Collaboration Hygiene

Follow these rules whenever working on either the local copy or the remote/cloud copy of a synced vault:

### Maintaining Ignore Rules
- Before generating new local-only files (dependencies, caches, exports, backups, private data), check **both** `<vault>/.vaultignore` and any project `.gitignore`, updating them *before* creating the files.
- Prefer project-specific paths (e.g., `- /workspace/my-project/cache/`) over broad patterns that could hide useful deliverables elsewhere.
- Never upload `.vaultignore` or `.nosync` to remote storage.
- After editing `.vaultignore` on the local host, run `vault-sync preview` and report the change to the human — **never run `vault-sync rebaseline` or delete remote copies without explicit human approval**.

### Uploading From Remote/Cloud Agents
- Work in a local scratch directory outside the shared vault. Before uploading, review changed files and sizes and select only intended deliverables (source code, tests, manifests/lockfiles, notes, docs).
- Never upload `node_modules/`, virtual environments, `.git/`, build output, coverage reports, logs, temporary drafts, duplicate downloads, secrets, `.env`, or private keys.
- Ask before uploading large datasets, archives, or unrequested binaries.

### Concurrent Edits & Conflicts
- Check `vault-sync status` on the local host before picking up remote work; if an expected file is missing, wait for the next sync cycle rather than recreating it.
- Refresh the target file immediately before saving; reconcile edits if it changed since you read it. Edit binary/spreadsheet files one editor at a time.
- On cloud drives (e.g. Google Drive), resolve existing files by path and update by file ID rather than uploading duplicate filenames. Keep ordinary formats (`.md`, `.json`, `.xlsx`) — avoid cloud-native Docs/Sheets/shortcuts, which do not sync.
- Never delete `.vault-check-*` marker files, never overwrite unrelated files, and flag any `.conflict*` copies for human review.
- When handing off work across agents, state the vault-relative path and which side (local or remote) was verified.
