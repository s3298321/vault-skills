---
name: vault-organizer
description: Opinionated vault folder layout (.kb, documents, temp, workspace, organizer) and file-backed personal planning workflow (Purposes, Strategic Goals, Tactical Goals, Kanban states, journals, actions, associations, and review cadences). Load this skill whenever structuring a vault, creating or organizing projects/notes/documents, checking what's on the user's plate/docket, priorities, upcoming deadlines, routines, tasks, or waiting items, steering Purposes, planning Strategic Goals, managing Tactical Goals, running daily/weekly/monthly check-ins or reviews, or editing organizer JSON files.
---

# Vault Organizer — Structure & Personal Planning Guide

A vault is a folder structured and managed in a specific way described below.

Use this skill whenever helping the user structure a personal vault, organize projects and knowledge, check what's on their plate/docket or coming up, or plan, review, coach, and manage personal work in `organizer/`.

---

## 1. Vault Directory Structure

A vault organizes personal work into five core folders plus root `AGENTS.md` and `.agents/skills/`:

| Path | Purpose |
| --- | --- |
| `AGENTS.md` | Vault overview: owner context, custom top-level folders explanation (e.g., `journal/`), and vault-specific rules. |
| `.agents/skills/` | Harness-agnostic skills installed into the vault. |
| `.kb/` | General cross-project knowledge base for agents working in the vault. Durable notes, references, and facts useful across multiple projects. Write here when valuable reusable knowledge emerges. |
| `documents/` | Persistent reusable documents (administrative PDFs, contracts, records, statements). |
| `temp/` | Temporary files, scratch drafts, and disposable artifacts safe to lose. |
| `workspace/` | Active projects, issues, and initiatives, **one folder per topic**. |
| `workspace/_archive/` | Completed, retired, or inactive project folders preserved for historical context. |
| `organizer/` | File-backed personal planning entities (`purposes/`, `strategic-goals/`, `tactical-goals/`). |

### Workspace Project Conventions
- **Folder naming:** Descriptive and short, **no more than 5 words**, always **lowercase separated by hyphens** (e.g., `home-network-upgrade`).
- **Project memory:** Keep an `AGENTS.md` inside each project folder summarizing its premise, approach, and objective. Add a `MEMORY.md` when a long-running project needs persistent working memory across sessions.
- **Temporal awareness:** Always pay attention to the user's message timestamp, the current date, and file creation/modification dates, timing is often critical context.
- **Custom folders:** Users may add custom top-level folders (such as `journal/`) and optionally document their rules in root `AGENTS.md`.

---

## 2. The Three-Tier Planning Model (`organizer/`)

Organizer structures personal execution across three altitudes:

### Tier 1: Purpose (`organizer/purposes/` — *Why*, enduring life compass)
- **What it is:** A stable, overarching life purpose (most people keep **2–4**).
- **How to work with it:** Capture guiding principles in `definition` and use its **Journal** for ongoing steering reflections (*"what matters right now?"*, *"where am I drifting?"*, *"which Strategic Goals should start, pause, or pivot?"*). Broad directions without a finish line stay in Purpose journals rather than becoming vague Strategic Goals.

### Tier 2: Strategic Goal (`organizer/strategic-goals/` — *What & measurable outcome*)
- **What it is:** A concrete, achievable, measurable medium-to-long-term commitment nested under a `purposeId` (or `null`).
- **Required clarity:**
  - **Definition:** Scope, strategy, key constraints.
  - **Result:** Observable, verifiable finish condition (not vague effort). Update with the actual outcome when finished or pivoted.
  - **Target Date:** Concrete `YYYY-MM-DD` horizon. Moderate tolerance for deliberate pivots — always log pivot rationale in the Strategic Goal's journal.
  - **Status:** `active` or `archived`.

### Tier 3: Tactical Goal (`organizer/tactical-goals/` — *How & concrete delivery*)
- **What it is:** A short-to-medium horizon deliverable or recurring practice with a rigid timeline.
- **Linked to a Strategic Goal (`strategicGoalId` set):** Advances a Strategic Goal; should have a concrete `targetDate`, unless the absence of it is explained in its journal.
- **Standalone (`strategicGoalId: null`):** One-off errands or small tasks outside any long-term strategy; `targetDate` optional.
- **Key fields:**
  - **Objective:** Crisp deliverable or recurring cadence + trigger cue. If the first concrete action isn't obvious, the Tactical Goal is too vague, so before that the Tactical Goal is actually research and clarification, which can be a valid Tactical Goal in itself.
  - **Result:** Concrete deliverable proof or outcome upon completion.
  - **Associations:** Link vault files/folders (`source: "filesystem"`, vault-relative paths under `workspace/`, `documents/`, `.kb/`, etc.) *to* the Tactical Goal. Keep files organized naturally in the vault; attach paths to organizer items, never vice versa.
  - **Actions:** Lightweight steps within a Tactical Goal (`{ id, label, dueAt, status }`, where `dueAt` is `null`, `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` and `status` is `planned | done | cancelled`). Actions never automatically change the Tactical Goal's Kanban `state`.

---

## 3. Kanban States & Flow Discipline

| State | Meaning |
| --- | --- |
| `requires_action` | Concrete work to execute ASAP. |
| `action_planned` | Next action is scheduled for a future date; nothing to do until then. |
| `requires_routine` | Recurring practice toward an objective (gym, language, weekly study). |
| `waiting` | Blocked strictly on something external (reply, delivery, review, event). |
| `benched` | Set aside temporarily because next steps are uncertain or capacity is unavailable. |
| `done` | Completed and verified. |

---

## 4. Journaling, Review Cadences & Anti-Patterns

- **Journaling:** Prefer appending concise timestamped `JournalEntry` objects to `journal[]` rather than rewriting older entries so the decision trail remains intact.
- **Daily check-in:** Inspect `requires_action` (sorted by nearest `targetDate`), `requires_routine`, upcoming `action_planned` / action `dueAt` dates, and any `waiting` item whose follow-up date arrived — alongside any connected calendar when asked what's on the docket, on their plate, or coming up; pick **priorities** for today.
- **Weekly review:** Audit `waiting`, audit `requires_action` & `requires_routine`, scan `benched`, verify every `active` Strategic Goal has at least one live Tactical Goal, and log brief progress entries on active Strategic Goals only if some meaningful progress was made.
- **Monthly reset:** Revisit Purposes, evaluate active Strategic Goals against `result` and `targetDate` (continue, pivot with rationale, or archive), think if the strategy is still the best we can do.
- **Anti-patterns:** Vague Strategic Goals (disguised directions), unanchored routines without cadence/cue, and over-planning dozens of speculative distant Tactical Goals.

---

## 5. Editing Organizer Files Directly & Integrity Rules

Read [`references/schema.md`](references/schema.md) for the exact JSON schemas, filename sanitization algorithm, ID rules and date formats.

Follow these rules whenever creating, editing, or deleting organizer files:

1. **Read before editing & preserve unknown fields:** Load the current JSON file before writing changes. Always bump `updatedAt` to the current ISO-8601 UTC timestamp.
2. **Keep filenames aligned:** Store entities as `<safe-title>--<id>.json`. When changing `title`, rename the file to match `<safe-title>--<id>.json`.
3. **Independent archiving:** Archiving (`status: "archived"`) is independent and non-cascading across Purposes, Strategic Goals, and Tactical Goals.
4. **Safe deletion & locked files (`.json.vlock`):**
   - Deleting a Strategic Goal sets `strategicGoalId: null` on its non-locked Tactical Goals.
   - Deleting a Purpose deletes its non-locked child Strategic Goals and unlinks their non-locked Tactical Goals — **and MUST be refused whenever ANY `.json.vlock` file exists in `organizer/strategic-goals/`**, because agents cannot read locked file contents to determine which Purpose they belong to.
   - Locked sibling files (`<safe-title>--<id>.json.vlock`) follow **`vault-lock`** rules: you may read `<safe-title>` and `<id>` from filenames for structural context (such as displaying a locked parent's name), but you must **never** open, decrypt, modify, overwrite, or delete `.vlock` files.
5. **Deterministic scripts (when shell access is available):**
   - Scaffold a new vault idempotently:
     ```bash
     node scripts/init-vault.mjs <vault-dir>
     ```
   - Validate schema integrity, ID uniqueness, parent links and filename alignment after batch or structural edits:
     ```bash
     node scripts/validate-organizer.mjs <vault-dir> [--json]
     ```
   *(Resolve `scripts/...` relative to this skill's directory.)*
