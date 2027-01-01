---
name: vault-organizer
description: Opinionated vault folder layout (.kb, documents, temp, workspace, organizer) and file-backed personal planning workflow (Purposes, Strategic Goals, Tacticals, Kanban states, journals, actions, associations, and review cadences). Load this skill whenever structuring a vault, creating or organizing projects/notes/documents, steering Purposes, planning Strategic Goals, managing Tacticals, running reviews, or editing organizer JSON files.
---

# Vault Organizer — Structure & Personal Planning Guide

Use this skill whenever helping the user structure a personal vault, organize projects and knowledge, or plan, review, coach, and manage personal work in `organizer/`.

---

## 1. Vault Directory Structure

A vault organizes personal work into five core folders plus root `AGENTS.md` and `.agents/skills/`:

| Path | Purpose | Synced by default? |
| --- | --- | --- |
| `AGENTS.md` | Vault overview: owner context, custom top-level folders (e.g., `journal/`), and vault-specific rules. | Yes |
| `.agents/skills/` | Harness-agnostic skills installed into the vault. | Yes |
| `.kb/` | General cross-project knowledge base — durable notes, references, and facts useful across multiple projects. Write here when valuable reusable knowledge emerges. | Yes |
| `documents/` | Persistent reusable documents (administrative PDFs, contracts, records, statements). | Yes |
| `temp/` | Temporary files, scratch drafts, and disposable artifacts safe to lose. | No |
| `workspace/` | Active projects, issues, and initiatives — **one folder per topic**. | Yes |
| `workspace/_archive/` | Completed, retired, or inactive project folders preserved for historical context. | Yes |
| `organizer/` | File-backed personal planning entities (`purposes/`, `goals/`, `tacticals/`, optional `activity.jsonl`). | Yes |

### Workspace Project Conventions
- **Folder naming:** Descriptive and short — **no more than 5 words**, always **lowercase separated by hyphens** (e.g., `home-network-upgrade`).
- **Project memory:** Keep an `AGENTS.md` inside each project folder summarizing its premise, approach, and objective. Add a `MEMORY.md` when a long-running project needs persistent working memory across sessions.
- **Temporal awareness:** Always pay attention to the user's message timestamp, the current date, and file creation/modification dates — timing is often critical context.
- **Custom folders:** Users may add custom top-level folders (such as a private `journal/`) and document their rules in root `AGENTS.md`.
- **Organizer path discovery:** Default location is `organizer/` at the vault root. If root `AGENTS.md` declares a different planner path, use that path.

---

## 2. The Three-Tier Planning Model (`organizer/`)

Planner structures personal execution across three altitudes:

### Tier 1: Purpose (`organizer/purposes/` — *Why*, enduring life compass)
- **What it is:** A stable, overarching life purpose (most people keep **2–4**). Purposes do not "finish."
- **How to work with it:** Capture guiding principles in `definition` and use its **Journal** for ongoing steering reflections (*"what matters right now?"*, *"where am I drifting?"*, *"which Strategic Goals should start, pause, or pivot?"*). Broad directions without a finish line stay in Purpose journals rather than becoming vague goals.

### Tier 2: Strategic Goal (`organizer/goals/` — *What & measurable outcome*)
- **What it is:** A concrete, achievable, measurable medium-to-long-term commitment (typically **1–12 months**, often quarterly/13-week horizons) nested under a `purposeId` (or `null`).
- **Required clarity:**
  - **Definition:** Scope, strategy, key constraints, and what is explicitly *out of scope*.
  - **Result:** Observable, verifiable finish condition (not vague effort). Update with the actual outcome when finished or pivoted.
  - **Target Date:** Concrete `YYYY-MM-DD` horizon. Moderate tolerance for deliberate pivots — always log pivot rationale in the Goal's journal.
  - **Status:** `active` or `archived`.
- **WIP discipline:** Limit active Strategic Goals ("Rocks") to **2–4 across all Purposes**.
- **Risk anticipation (Premortem & WOOP):** Before committing to a new Strategic Goal, run a quick **Premortem** (*"Imagine it is the target date and this goal failed — what went wrong?"*) and **WOOP** (*Wish, Outcome, Obstacle, Plan*). Record failure modes and **If-Then** mitigations in `definition` or the initial journal entry.

### Tier 3: Tactical (`organizer/tacticals/` — *How & concrete delivery*)
- **What it is:** A short-horizon deliverable or recurring practice (days to a few weeks) with a rigid timeline.
- **Goal-linked (`strategicGoalId` set):** Advances a Strategic Goal; should almost always have a concrete `targetDate`.
- **Standalone (`strategicGoalId: null`):** One-off errands or small tasks outside any long-term strategy; `targetDate` optional.
- **Key fields:**
  - **Objective:** Crisp deliverable or recurring cadence + trigger cue. If the first concrete action isn't obvious, the tactical is too vague.
  - **Result:** Concrete deliverable proof or outcome upon completion.
  - **Associations:** Link vault files/folders (`source: "filesystem"`, vault-relative paths under `workspace/`, `documents/`, `.kb/`, etc.) *to* the Tactical. Keep files organized naturally in the vault; attach paths to planner items, never vice versa.
  - **Actions:** Lightweight per-tactical steps (`{ id, label, dueAt, status }`, where `dueAt` is `null`, `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` and `status` is `planned | done | cancelled`). Actions never automatically change the Tactical's Kanban `state`.

---

## 3. Kanban States & Flow Discipline

| State | Meaning | Best Practices |
| --- | --- | --- |
| `requires_action` | Concrete work to execute ASAP. | Keep tight personal WIP (**2–5 items max**). Pull new work only as capacity opens. Split or diagnose cards slipping past `targetDate`. |
| `action_planned` | Next action is scheduled for a future date; nothing to do until then. | Add the scheduled step(s) in `actions` with `dueAt`. Move back to `requires_action` when it's time to act. |
| `requires_routine` | Recurring practice toward an objective (gym, language, weekly study). | State cadence, **If-Then** cue, and review horizon in `objective`. Log check-ins in `journal`. |
| `waiting` | Blocked strictly on something external (reply, delivery, review, event). | Note *who/what* you are waiting on and set a follow-up `targetDate`. |
| `benched` | Parked because next steps are uncertain or capacity is unavailable. | Review regularly: clarify and promote to `requires_action`, or delete if obsolete. |
| `done` | Completed and verified. | Record actual outcome in `result` and a brief closing note in `journal`. |

---

## 4. Journaling, Review Cadences & Anti-Patterns

- **Journaling:** Prefer appending concise timestamped `JournalEntry` objects to `journal[]` rather than rewriting older entries so the decision trail remains intact.
- **Daily check-in (2–5 min):** Inspect `requires_action` (sorted by nearest `targetDate`) and `requires_routine`; pick **1–3 priorities** for today; flag any `waiting` item whose follow-up date arrived.
- **Weekly review (20–45 min):** Audit `waiting`, audit `requires_action` & `requires_routine`, scan `benched`, verify every `active` Strategic Goal has at least one live Tactical, and log brief progress entries on active Strategic Goals.
- **Monthly / Quarterly reset (45–60 min):** Revisit Purposes, evaluate active Strategic Goals against `result` and `targetDate` (continue, pivot with rationale, or archive), keep 2–4 active Rocks, run Premortems on new goals, and decompose only the first **1–3 concrete Tacticals**.
- **Anti-patterns to coach gently:** Vague Strategic Goals (disguised directions), disguised multi-step projects stuffed into one Tactical, orphaned active Strategic Goals with zero active Tacticals, excessive `requires_action` WIP, unanchored routines without cadence/cue, and over-planning dozens of speculative distant tacticals.

---

## 5. Editing Planner Files Directly & Integrity Rules

Read [`references/schema.md`](references/schema.md) for the exact JSON schemas, filename sanitization algorithm, ID rules, date formats, and `activity.jsonl` specification.

Follow these rules whenever creating, editing, or deleting planner files:

1. **Read before editing & preserve unknown fields:** Load the current JSON file before writing changes. Always bump `updatedAt` to the current ISO-8601 UTC timestamp.
2. **Keep filenames aligned:** Store entities as `<safe-title>--<id>.json`. When changing `title`, rename the file to match `<safe-title>--<id>.json`.
3. **Independent archiving:** Archiving (`status: "archived"`) is independent and non-cascading across Purposes, Strategic Goals, and Tacticals.
4. **Safe deletion & locked files (`.json.vlock`):**
   - Deleting a Strategic Goal sets `strategicGoalId: null` on its non-locked Tacticals.
   - Deleting a Purpose deletes its non-locked child Goals and unlinks their non-locked Tacticals — **and MUST be refused whenever ANY `.json.vlock` file exists in `organizer/goals/`**, because agents cannot read locked goal contents to determine which Purpose they belong to.
   - Locked sibling files (`<safe-title>--<id>.json.vlock`) follow **`vault-lock`** rules: you may read `<safe-title>` and `<id>` from filenames for structural context (such as displaying a locked parent's name), but you must **never** open, decrypt, modify, overwrite, or delete `.vlock` files.
5. **Activity log (`organizer/activity.jsonl`, optional):** On non-locked mutations, you may append a matching JSONL entry (`actor: "agent"`) following `references/schema.md`. **Never** write locked (`.vlock`) item data to `activity.jsonl`. You can inspect `organizer/activity.jsonl` during reviews to spot slipped target dates (`target_date_changed`), bounced states, or recent changes.
6. **Deterministic scripts (when shell access is available):**
   - Scaffold a new vault idempotently:
     ```bash
     node scripts/init-vault.mjs <vault-dir> [--organizer-dir organizer]
     ```
   - Validate schema integrity, ID uniqueness, parent links, filename alignment, and `activity.jsonl` after batch or structural edits:
     ```bash
     node scripts/validate-organizer.mjs <vault-dir> [--organizer-dir organizer] [--json]
     ```
   *(Resolve `scripts/...` relative to this skill's directory.)*
