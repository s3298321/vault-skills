# Vault Organizer — File & JSON Schema Reference

This document is the authoritative data specification for `<vault>/organizer/` (or a custom organizer folder declared in root `AGENTS.md`).

---

## 1. Directory Tree

```text
organizer/
├── purposes/
│   └── <safe-title>--<id>.json         (or .json.vlock if locked)
├── goals/
│   └── <safe-title>--<id>.json         (or .json.vlock if locked)
├── tacticals/
│   └── <safe-title>--<id>.json         (or .json.vlock if locked)
└── activity.jsonl                      (optional append-only event log)
```

---

## 2. Filename & ID Rules

### Entity ID (`id`)
- Regex: `^[A-Za-z0-9][A-Za-z0-9._-]*$`
- Length: `1` to `128` characters
- Forbidden substrings: `..` and `--`
- Recommended generators: UUIDv4 (hyphens are single `-`) or compact prefixed random IDs such as `pur_<8hex>`, `gol_<8hex>`, `tac_<8hex>`.
- IDs MUST be unique within each collection (`purposes`, `goals`, `tacticals`), including across locked `.json.vlock` siblings.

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
| `targetDate` | `null` or valid calendar date `"YYYY-MM-DD"` |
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

### 4.2 Strategic Goal (`organizer/goals/<safe-title>--<id>.json`)

```json
{
  "id": "gol_run10k",
  "purposeId": "pur_health",
  "title": "Run a 10K under 50 minutes",
  "definition": "Build aerobic base over 12 weeks; out of scope: marathon volume.",
  "result": "Timed 10K run under 50:00.",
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
| `definition` | `string` | Scope, strategy, premortem risks, non-goals |
| `result` | `string` | Measurable finish condition or achieved outcome |
| `targetDate` | `string \| null` | `null` or `"YYYY-MM-DD"` |
| `status` | `"active" \| "archived"` | Non-cascading |
| `journal` | `JournalEntry[]` | Chronological entries |
| `private` | `boolean` | `false` for plaintext `.json` files |
| `createdAt` / `updatedAt` | `string` | ISO-8601 timestamps |

### 4.3 Tactical (`organizer/tacticals/<safe-title>--<id>.json`)

```json
{
  "id": "tac_plan",
  "strategicGoalId": "gol_run10k",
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
| `objective` | `string` | Concrete deliverable or routine cadence/trigger |
| `result` | `string` | Proof of delivery / completion outcome |
| `targetDate` | `string \| null` | `null` or `"YYYY-MM-DD"` |
| `state` | `TacticalState` | `"requires_action" \| "action_planned" \| "requires_routine" \| "waiting" \| "benched" \| "done"` |
| `status` | `"active" \| "archived"` | Non-cascading |
| `associations` | `TacticalAssociation[]` | Linked vault files/folders (`source: "filesystem"`) or external sources |
| `actions` | `TacticalAction[]` | Lightweight planned steps (`status`: `"planned" \| "done" \| "cancelled"`) |
| `journal` | `JournalEntry[]` | Chronological entries |
| `private` | `boolean` | `false` for plaintext `.json` files |
| `createdAt` / `updatedAt` | `string` | ISO-8601 timestamps |

### 4.4 Sub-Objects

- **`JournalEntry`:** `{ id: string, timestamp: ISOString, text: string, updatedAt?: ISOString }`
- **`TacticalAction`:** `{ id: string, label: string, dueAt: null | "YYYY-MM-DD" | "YYYY-MM-DDTHH:mm", status: "planned" | "done" | "cancelled", createdAt: ISOString, updatedAt: ISOString }`
- **`TacticalAssociation`:** `{ id: string, source: string, kind: string, name: string, reference: string, addedAt: ISOString }`
  - For vault files/folders, use `source: "filesystem"`, `kind: "file" | "folder"`, `name: "<basename>"`, and `reference: "<vault-relative-posix-path>"`. Other `source` strings are preserved for extensibility.

---

## 5. Activity Log (`organizer/activity.jsonl`, Optional)

Append-only newline-delimited JSON. **Never log locked (`.vlock`) items.**

Each line is a JSON object:
```json
{
  "id": "log_1",
  "timestamp": "2027-01-01T08:10:00.000Z",
  "actor": "agent",
  "action": "state_changed",
  "entityType": "tactical",
  "entityId": "tac_plan",
  "entityTitle": "Draft 12-week training schedule",
  "summary": "Changed state of Tactical Goal \"Draft 12-week training schedule\" from requires_action to done",
  "changes": [{ "field": "state", "from": "requires_action", "to": "done" }]
}
```

- `actor`: `"user" | "agent"`
- `entityType`: `"purpose" | "goal" | "tactical"`
- `action`: one of `created`, `updated`, `archived`, `unarchived`, `state_changed`, `target_date_added`, `target_date_changed`, `target_date_removed`, `reparented`, `deleted`, `journal_added`, `journal_updated`, `journal_deleted`, `association_added`, `association_removed`, `action_added`, `action_updated`, `action_deleted`
- `changes` (optional): `Array<{ field: string, from: unknown, to: unknown }>`
- `details` (optional): `Record<string, unknown>`
