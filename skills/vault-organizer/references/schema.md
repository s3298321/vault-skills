# Vault Organizer — File & JSON Schema Reference

This document is the authoritative data specification for `<vault>/organizer/`.

---

## 1. Directory Tree

```text
organizer/
├── purposes/
│   └── <safe-title>--<id>.json         (or .json.vlock if locked)
├── strategic-goals/
│   └── <safe-title>--<id>.json         (or .json.vlock if locked)
└── tactical-goals/
    └── <safe-title>--<id>.json         (or .json.vlock if locked)
```

---

## 2. Filename & ID Rules

### Entity ID (`id`)
- Regex: `^[A-Za-z0-9][A-Za-z0-9._-]*$`
- Length: `1` to `128` characters
- Forbidden substrings: `..` and `--`
- Recommended generators: UUIDv4 (hyphens are single `-`) or compact prefixed random IDs such as `pur_<8hex>`, `sg_<8hex>`, `tg_<8hex>`.
- IDs MUST be unique within each collection (`purposes`, `strategic-goals`, `tactical-goals`), including across locked `.json.vlock` siblings.

### Filename Convention
`<safe-title>--<id>.json` (plaintext) or `<safe-title>--<id>.json.vlock` (locked via `vault-lock`).

Parsing always splits on the **last** `--` before `.json` / `.json.vlock`, so titles containing `--` remain valid.

### Title Sanitization (`<safe-title>`)
1. Replace any character matching `[/\x00-\x1f\\:*?"<>|]` with a single space (` `).
2. Collapse runs of whitespace (`\s+`) into a single space.
3. Strip leading `.` and whitespace.
4. Truncate to at most `80` characters.
5. Strip trailing `.` and whitespace.
6. If the result is empty, fall back to `"untitled"`.

When renaming an item's `title`, rename the file on disk to match `<safe-title>--<id>.json`.

---

## 3. Timestamp & Date Formats

| Field(s) | Format |
| --- | --- |
| `createdAt`, `updatedAt`, `timestamp`, `addedAt` | ISO-8601 UTC timestamp, e.g. `"2027-01-01T12:00:00.000Z"` |
| `targetDate`, `routines[].endDate` | `null` or valid calendar date `"YYYY-MM-DD"` |
| `actions[].dueAt` | `null`, valid calendar date `"YYYY-MM-DD"`, or local datetime `"YYYY-MM-DDTHH:mm"` |

---

## 4. Entity JSON Schemas

### 4.1 Purpose (`organizer/purposes/<safe-title>--<id>.json`)

```json
{
  "id": "pur_health",
  "title": "Health & Energy",
  "definition": "Build durable physical and mental vitality.",
  "status": "active",
  "journal": [
    {
      "id": "j_1",
      "timestamp": "2027-01-01T08:00:00.000Z",
      "text": "Quarterly steering reflection."
    }
  ],
  "private": false,
  "createdAt": "2027-01-01T08:00:00.000Z",
  "updatedAt": "2027-01-01T08:00:00.000Z"
}
```

| Field | Type | Constraints |
| --- | --- | --- |
| `id` | `string` | Valid entity ID; matches filename `<id>` |
| `title` | `string` | Non-empty |
| `definition` | `string` | Philosophy, guiding principles, scope (may be `""`) |
| `status` | `"active" \| "archived"` | Non-cascading |
| `journal` | `JournalEntry[]` | Chronological entries |
| `private` | `boolean` | `false` for plaintext `.json` files |
| `createdAt` | `string` | ISO-8601 timestamp |
| `updatedAt` | `string` | ISO-8601 timestamp (bump on every edit) |

### 4.2 Strategic Goal (`organizer/strategic-goals/<safe-title>--<id>.json`)

```json
{
  "id": "sg_run10k",
  "purposeId": "pur_health",
  "title": "Run a 10K under 50 minutes",
  "definition": "Build aerobic base over 12 weeks (3-4 runs per week) to complete a timed 10K run under 50:00.",
  "result": "",
  "targetDate": "2027-04-01",
  "status": "active",
  "journal": [],
  "private": false,
  "createdAt": "2027-01-01T08:05:00.000Z",
  "updatedAt": "2027-01-01T08:05:00.000Z"
}
```

| Field | Type | Constraints |
| --- | --- | --- |
| `id` | `string` | Valid entity ID; matches filename `<id>` |
| `purposeId` | `string \| null` | `null` or ID of an existing Purpose (plaintext or `.json.vlock`) |
| `title` | `string` | Non-empty |
| `definition` | `string` | Scope, strategy, key constraints, and target outcome / finish condition |
| `result` | `string` | Leave empty (`""`) while active; fill only when done, cancelled, or otherwise closed with the actual outcome of the work (never the planned goal — that belongs in `definition`) |
| `targetDate` | `string \| null` | `null` or `"YYYY-MM-DD"` |
| `status` | `"active" \| "archived"` | Non-cascading |
| `journal` | `JournalEntry[]` | Chronological entries |
| `private` | `boolean` | `false` for plaintext `.json` files |
| `createdAt` / `updatedAt` | `string` | ISO-8601 timestamps |

### 4.3 Tactical Goal (`organizer/tactical-goals/<safe-title>--<id>.json`)

```json
{
  "id": "tg_plan",
  "strategicGoalId": "sg_run10k",
  "title": "Draft 12-week training schedule",
  "objective": "Write weekly mileage and interval plan in workspace/running-plan.",
  "result": "",
  "targetDate": "2027-01-10",
  "state": "requires_action",
  "status": "active",
  "associations": [
    {
      "id": "assoc_1",
      "source": "filesystem",
      "kind": "folder",
      "name": "running-plan",
      "reference": "workspace/running-plan",
      "addedAt": "2027-01-01T08:10:00.000Z"
    }
  ],
  "actions": [
    {
      "id": "act_1",
      "label": "Run baseline 5K time trial",
      "dueAt": "2027-01-03T09:00",
      "status": "planned",
      "createdAt": "2027-01-01T08:10:00.000Z",
      "updatedAt": "2027-01-01T08:10:00.000Z"
    }
  ],
  "routines": [
    {
      "id": "rtn_1",
      "label": "30-minute Zone 2 run (Mon/Wed/Fri)",
      "endDate": "2027-04-01",
      "status": "ongoing",
      "createdAt": "2027-01-01T08:10:00.000Z",
      "updatedAt": "2027-01-01T08:10:00.000Z"
    }
  ],
  "journal": [],
  "private": false,
  "createdAt": "2027-01-01T08:10:00.000Z",
  "updatedAt": "2027-01-01T08:10:00.000Z"
}
```

| Field | Type | Constraints |
| --- | --- | --- |
| `id` | `string` | Valid entity ID; matches filename `<id>` |
| `strategicGoalId` | `string \| null` | `null` (standalone) or ID of an existing Strategic Goal (plaintext or `.json.vlock`) |
| `title` | `string` | Non-empty |
| `objective` | `string` | Concrete deliverable/result to be achieved, or routine cadence/trigger |
| `result` | `string` | Leave empty (`""`) while open/active; fill only when done, cancelled, or otherwise closed with the actual outcome of the work (never the planned goal — that belongs in `objective`) |
| `targetDate` | `string \| null` | `null` or `"YYYY-MM-DD"` |
| `state` | `TacticalGoalState` | `"requires_action" \| "action_planned" \| "requires_routine" \| "waiting" \| "benched" \| "done"` |
| `status` | `"active" \| "archived"` | Non-cascading |
| `associations` | `TacticalGoalAssociation[]` | Linked vault files/folders (`source: "filesystem"`) or external sources |
| `actions` | `TacticalGoalAction[]` | Lightweight planned steps (`status`: `"planned" \| "done" \| "cancelled"`) |
| `routines` | `TacticalGoalRoutine[]` | Recurring practices within the Tactical Goal (`status`: `"ongoing" \| "stopped"`); optional on legacy files (treated as `[]`) |
| `journal` | `JournalEntry[]` | Chronological entries |
| `private` | `boolean` | `false` for plaintext `.json` files |
| `createdAt` / `updatedAt` | `string` | ISO-8601 timestamps |

### 4.4 Sub-Objects

- **`JournalEntry`:** `{ id: string, timestamp: ISOString, text: string, updatedAt?: ISOString }` — Human-owned by default; agents must not write, append, or update `journal[]` entries unless explicitly asked (record agent observations and progress in `.kb/` or `workspace/<project>/` instead).
- **`TacticalGoalAction`:** `{ id: string, label: string, dueAt: null | "YYYY-MM-DD" | "YYYY-MM-DDTHH:mm", status: "planned" | "done" | "cancelled", createdAt: ISOString, updatedAt: ISOString }`
- **`TacticalGoalRoutine`:** `{ id: string, label: string, endDate: null | "YYYY-MM-DD", status: "ongoing" | "stopped", createdAt: ISOString, updatedAt: ISOString }`
- **`TacticalGoalAssociation`:** `{ id: string, source: string, kind: string, name: string, reference: string, addedAt: ISOString }`
  - For vault files/folders, use `source: "filesystem"`, `kind: "file" | "folder"`, `name: "<basename>"`, and `reference: "<vault-relative-posix-path>"`. Other `source` strings are preserved for extensibility.
