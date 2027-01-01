#!/usr/bin/env node
/**
 * Deterministic planner integrity validator for vault-organizer.
 * Zero external dependencies — Node.js >= 20 ESM.
 *
 * PRIVACY INVARIANT: Never opens or reads `.vlock` files. Locked entity IDs are
 * parsed strictly from `<safe-title>--<id>.json.vlock` filenames.
 *
 * Usage:
 *   node validate-organizer.mjs <vault-dir> [--organizer-dir organizer] [--json]
 */

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_ORGANIZER_DIR = 'organizer'
const MAX_TITLE_FILENAME_LEN = 80
const MAX_ENTITY_ID_LEN = 128
const VALID_ENTITY_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const JSON_SUFFIX = '.json'
const LOCKED_SUFFIX = '.json.vlock'

const ISO_TIMESTAMP_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|([+-])(\d{2}):(\d{2}))$/
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

const VALID_STATUSES = new Set(['active', 'archived'])
const VALID_TACTICAL_STATES = new Set([
  'requires_action',
  'action_planned',
  'requires_routine',
  'waiting',
  'benched',
  'done'
])
const VALID_ACTION_STATUSES = new Set(['planned', 'done', 'cancelled'])
const VALID_LOG_ACTORS = new Set(['user', 'agent'])
const VALID_LOG_ENTITY_TYPES = new Set(['purpose', 'goal', 'tactical'])
const VALID_LOG_ACTIONS = new Set([
  'created',
  'updated',
  'archived',
  'unarchived',
  'state_changed',
  'target_date_added',
  'target_date_changed',
  'target_date_removed',
  'reparented',
  'deleted',
  'journal_added',
  'journal_updated',
  'journal_deleted',
  'association_added',
  'association_removed',
  'action_added',
  'action_updated',
  'action_deleted'
])

export function sanitizeFilenameTitle(title) {
  if (typeof title !== 'string') return 'untitled'
  const cleaned = title
    .replace(/[/\x00-\x1f\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .slice(0, MAX_TITLE_FILENAME_LEN)
    .replace(/[.\s]+$/, '')
  return cleaned || 'untitled'
}

export function isValidEntityId(id) {
  if (typeof id !== 'string') return false
  if (id.length === 0 || id.length > MAX_ENTITY_ID_LEN) return false
  if (id.includes('..') || id.includes('--')) return false
  return VALID_ENTITY_ID_RE.test(id)
}

export function parseEntityFilename(filename) {
  if (
    typeof filename !== 'string' ||
    !filename ||
    filename.includes('/') ||
    filename.includes('\\') ||
    filename.includes('\0')
  ) {
    return null
  }

  let encrypted
  let stem
  if (filename.endsWith(LOCKED_SUFFIX)) {
    encrypted = true
    stem = filename.slice(0, -LOCKED_SUFFIX.length)
  } else if (filename.endsWith(JSON_SUFFIX)) {
    encrypted = false
    stem = filename.slice(0, -JSON_SUFFIX.length)
  } else {
    return null
  }

  const sepIdx = stem.lastIndexOf('--')
  if (sepIdx <= 0) return null

  const title = stem.slice(0, sepIdx)
  const id = stem.slice(sepIdx + 2)
  if (!title || !isValidEntityId(id)) return null

  return { title, id, encrypted }
}

function isRealCalendarDate(yearStr, monthStr, dayStr) {
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

function isValidIsoTimestamp(value) {
  if (typeof value !== 'string') return false
  const m = ISO_TIMESTAMP_RE.exec(value)
  if (!m) return false
  if (!isRealCalendarDate(m[1], m[2], m[3])) return false
  const hour = Number(m[4])
  const minute = Number(m[5])
  const second = Number(m[6])
  if (hour > 23 || minute > 59 || second > 59) return false
  if (m[7] !== 'Z') {
    const offHour = Number(m[9])
    const offMin = Number(m[10])
    if (offHour > 23 || offMin > 59) return false
  }
  return !Number.isNaN(Date.parse(value))
}

function isValidDateOnly(value) {
  if (typeof value !== 'string') return false
  const m = DATE_ONLY_RE.exec(value)
  if (!m) return false
  return isRealCalendarDate(m[1], m[2], m[3])
}

function isValidDueAt(value) {
  if (value === null) return true
  if (typeof value !== 'string') return false
  if (isValidDateOnly(value)) return true
  const m = LOCAL_DATETIME_RE.exec(value)
  if (!m) return false
  const hour = Number(m[4])
  const minute = Number(m[5])
  return isRealCalendarDate(m[1], m[2], m[3]) && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59
}

function normalizeRelSubdir(raw) {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0') || path.isAbsolute(raw)) {
    throw new Error(`Invalid relative organizer directory: ${raw}`)
  }
  const parts = raw
    .trim()
    .replaceAll('\\', '/')
    .split('/')
    .filter((seg) => seg !== '' && seg !== '.')
  if (parts.length === 0 || parts.includes('..')) {
    throw new Error(`Invalid relative organizer directory: ${raw}`)
  }
  return parts.join('/')
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateJournalArray(journal, relFile, addError) {
  if (!Array.isArray(journal)) {
    addError('INVALID_FIELD', relFile, '`journal` must be an array.')
    return
  }
  for (let i = 0; i < journal.length; i++) {
    const entry = journal[i]
    if (!isPlainObject(entry)) {
      addError('INVALID_FIELD', relFile, `\`journal[${i}]\` must be an object.`)
      continue
    }
    if (typeof entry.id !== 'string' || !entry.id.trim()) {
      addError('INVALID_FIELD', relFile, `\`journal[${i}].id\` must be a non-empty string.`)
    }
    if (!isValidIsoTimestamp(entry.timestamp)) {
      addError('INVALID_FIELD', relFile, `\`journal[${i}].timestamp\` must be an ISO-8601 timestamp.`)
    }
    if (typeof entry.text !== 'string') {
      addError('INVALID_FIELD', relFile, `\`journal[${i}].text\` must be a string.`)
    }
    if (entry.updatedAt !== undefined && !isValidIsoTimestamp(entry.updatedAt)) {
      addError('INVALID_FIELD', relFile, `\`journal[${i}].updatedAt\` must be an ISO-8601 timestamp.`)
    }
  }
}

function validateActionsArray(actions, relFile, addError) {
  if (!Array.isArray(actions)) {
    addError('INVALID_FIELD', relFile, '`actions` must be an array.')
    return
  }
  for (let i = 0; i < actions.length; i++) {
    const act = actions[i]
    if (!isPlainObject(act)) {
      addError('INVALID_FIELD', relFile, `\`actions[${i}]\` must be an object.`)
      continue
    }
    if (typeof act.id !== 'string' || !act.id.trim()) {
      addError('INVALID_FIELD', relFile, `\`actions[${i}].id\` must be a non-empty string.`)
    }
    if (typeof act.label !== 'string' || !act.label.trim()) {
      addError('INVALID_FIELD', relFile, `\`actions[${i}].label\` must be a non-empty string.`)
    }
    if (!isValidDueAt(act.dueAt)) {
      addError(
        'INVALID_FIELD',
        relFile,
        `\`actions[${i}].dueAt\` must be null, YYYY-MM-DD, or YYYY-MM-DDTHH:mm.`
      )
    }
    if (!VALID_ACTION_STATUSES.has(act.status)) {
      addError('INVALID_FIELD', relFile, `\`actions[${i}].status\` must be planned, done, or cancelled.`)
    }
    if (!isValidIsoTimestamp(act.createdAt)) {
      addError('INVALID_FIELD', relFile, `\`actions[${i}].createdAt\` must be an ISO-8601 timestamp.`)
    }
    if (!isValidIsoTimestamp(act.updatedAt)) {
      addError('INVALID_FIELD', relFile, `\`actions[${i}].updatedAt\` must be an ISO-8601 timestamp.`)
    }
  }
}

function validateAssociationsArray(associations, relFile, addError) {
  if (!Array.isArray(associations)) {
    addError('INVALID_FIELD', relFile, '`associations` must be an array.')
    return
  }
  for (let i = 0; i < associations.length; i++) {
    const assoc = associations[i]
    if (!isPlainObject(assoc)) {
      addError('INVALID_FIELD', relFile, `\`associations[${i}]\` must be an object.`)
      continue
    }
    for (const field of ['id', 'source', 'kind', 'name', 'reference']) {
      if (typeof assoc[field] !== 'string' || !assoc[field].trim()) {
        addError('INVALID_FIELD', relFile, `\`associations[${i}].${field}\` must be a non-empty string.`)
      }
    }
    if (!isValidIsoTimestamp(assoc.addedAt)) {
      addError('INVALID_FIELD', relFile, `\`associations[${i}].addedAt\` must be an ISO-8601 timestamp.`)
    }
  }
}

function validateEntityObject(collection, obj, parsedFilename, relFile, addError, addWarning) {
  if (!isPlainObject(obj)) {
    addError('INVALID_FIELD', relFile, 'Entity JSON root must be an object.')
    return
  }

  if (!isValidEntityId(obj.id)) {
    addError('INVALID_FIELD', relFile, `Invalid \`id\`: ${String(obj.id)}`)
  } else if (parsedFilename && obj.id !== parsedFilename.id) {
    addError(
      'FILENAME_ID_MISMATCH',
      relFile,
      `Filename ID '${parsedFilename.id}' does not match JSON id '${obj.id}'.`
    )
  }

  if (typeof obj.title !== 'string' || !obj.title.trim()) {
    addError('INVALID_FIELD', relFile, '`title` must be a non-empty string.')
  } else if (parsedFilename) {
    const expectedTitle = sanitizeFilenameTitle(obj.title)
    if (parsedFilename.title !== expectedTitle) {
      addWarning(
        'FILENAME_TITLE_DRIFT',
        relFile,
        `Filename title '${parsedFilename.title}' differs from sanitized title '${expectedTitle}'.`
      )
    }
  }

  if (!VALID_STATUSES.has(obj.status)) {
    addError('INVALID_FIELD', relFile, `Invalid \`status\`: ${String(obj.status)} (expected active or archived).`)
  }
  if (typeof obj.private !== 'boolean') {
    addError('INVALID_FIELD', relFile, '`private` must be a boolean.')
  } else if (obj.private === true) {
    addError(
      'INVALID_FIELD',
      relFile,
      'Plaintext `.json` files must have `private: false`; encrypted items must use `.json.vlock`.'
    )
  }
  if (!isValidIsoTimestamp(obj.createdAt)) {
    addError('INVALID_FIELD', relFile, '`createdAt` must be an ISO-8601 timestamp.')
  }
  if (!isValidIsoTimestamp(obj.updatedAt)) {
    addError('INVALID_FIELD', relFile, '`updatedAt` must be an ISO-8601 timestamp.')
  }
  validateJournalArray(obj.journal, relFile, addError)

  if (collection === 'purposes') {
    if (typeof obj.definition !== 'string') {
      addError('INVALID_FIELD', relFile, '`definition` must be a string.')
    }
  } else if (collection === 'goals') {
    if (obj.purposeId !== null && !isValidEntityId(obj.purposeId)) {
      addError('INVALID_FIELD', relFile, '`purposeId` must be null or a valid entity ID.')
    }
    if (typeof obj.definition !== 'string') {
      addError('INVALID_FIELD', relFile, '`definition` must be a string.')
    }
    if (typeof obj.result !== 'string') {
      addError('INVALID_FIELD', relFile, '`result` must be a string.')
    }
    if (obj.targetDate !== null && !isValidDateOnly(obj.targetDate)) {
      addError('INVALID_FIELD', relFile, '`targetDate` must be null or a valid YYYY-MM-DD date.')
    }
  } else if (collection === 'tacticals') {
    if (obj.strategicGoalId !== null && !isValidEntityId(obj.strategicGoalId)) {
      addError('INVALID_FIELD', relFile, '`strategicGoalId` must be null or a valid entity ID.')
    }
    if (typeof obj.objective !== 'string') {
      addError('INVALID_FIELD', relFile, '`objective` must be a string.')
    }
    if (typeof obj.result !== 'string') {
      addError('INVALID_FIELD', relFile, '`result` must be a string.')
    }
    if (obj.targetDate !== null && !isValidDateOnly(obj.targetDate)) {
      addError('INVALID_FIELD', relFile, '`targetDate` must be null or a valid YYYY-MM-DD date.')
    }
    if (!VALID_TACTICAL_STATES.has(obj.state)) {
      addError('INVALID_FIELD', relFile, `Invalid tactical \`state\`: ${String(obj.state)}.`)
    }
    validateAssociationsArray(obj.associations, relFile, addError)
    validateActionsArray(obj.actions, relFile, addError)
  }
}

function validateActivityLog(plannerAbs, plannerDirRel, addError) {
  const logAbs = path.join(plannerAbs, 'activity.jsonl')
  const relFile = `${plannerDirRel}/activity.jsonl`
  let st
  try {
    st = lstatSync(logAbs)
  } catch (err) {
    if (err && err.code === 'ENOENT') return
    throw err
  }
  if (st.isSymbolicLink()) {
    addError('SYMLINK_FORBIDDEN', relFile, 'activity.jsonl must not be a symlink.')
    return
  }
  if (!st.isFile()) {
    addError('INVALID_ACTIVITY_LOG', relFile, 'activity.jsonl must be a regular file.')
    return
  }

  const lines = readFileSync(logAbs, 'utf8').split(/\r?\n/u)
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim()
    if (!raw) continue
    let entry
    try {
      entry = JSON.parse(raw)
    } catch {
      addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: invalid JSON.`)
      continue
    }
    if (!isPlainObject(entry)) {
      addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: entry must be a JSON object.`)
      continue
    }
    if (typeof entry.id !== 'string' || !entry.id.trim()) {
      addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: missing string \`id\`.`)
    }
    if (!isValidIsoTimestamp(entry.timestamp)) {
      addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: invalid \`timestamp\`.`)
    }
    if (!VALID_LOG_ACTORS.has(entry.actor)) {
      addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: invalid \`actor\` (${String(entry.actor)}).`)
    }
    if (!VALID_LOG_ACTIONS.has(entry.action)) {
      addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: invalid \`action\` (${String(entry.action)}).`)
    }
    if (!VALID_LOG_ENTITY_TYPES.has(entry.entityType)) {
      addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: invalid \`entityType\` (${String(entry.entityType)}).`)
    }
    for (const field of ['entityId', 'entityTitle', 'summary']) {
      if (typeof entry[field] !== 'string') {
        addError('INVALID_ACTIVITY_LOG', relFile, `Line ${i + 1}: \`${field}\` must be a string.`)
      }
    }
  }
}

function dirHasPrivateMarker(dirAbs) {
  try {
    return readdirSync(dirAbs).some((name) => name.toLowerCase() === '.vlock-private')
  } catch {
    return false
  }
}

export function validateOrganizer(vaultDir, options = {}) {
  const organizerDirRel = normalizeRelSubdir(options.organizerDir ?? DEFAULT_ORGANIZER_DIR)
  const resolvedVault = path.resolve(vaultDir)
  const errors = []
  const warnings = []
  const counts = { purposes: 0, goals: 0, tacticals: 0, locked: 0 }

  const addError = (code, file, message) => errors.push({ code, file, message })
  const addWarning = (code, file, message) => warnings.push({ code, file, message })

  let vaultStat
  try {
    vaultStat = lstatSync(resolvedVault)
  } catch (err) {
    addError('MISSING_VAULT', vaultDir, `Vault directory does not exist: ${vaultDir}`)
    return { ok: false, organizerRoot: path.join(resolvedVault, organizerDirRel), counts, errors, warnings }
  }
  if (vaultStat.isSymbolicLink() || !vaultStat.isDirectory()) {
    addError('SYMLINK_FORBIDDEN', vaultDir, 'Vault root must be a real directory, not a symlink.')
    return { ok: false, organizerRoot: path.join(resolvedVault, organizerDirRel), counts, errors, warnings }
  }
  const realVault = realpathSync(resolvedVault)
  let organizerSubtreePrivate = dirHasPrivateMarker(realVault)

  // Check every prefix segment of organizerDirRel for symlinks and .vlock-private markers
  let organizerCursor = realVault
  let organizerExists = true
  for (const seg of organizerDirRel.split('/')) {
    organizerCursor = path.join(organizerCursor, seg)
    try {
      const st = lstatSync(organizerCursor)
      if (st.isSymbolicLink()) {
        addError('SYMLINK_FORBIDDEN', organizerDirRel, `Organizer path must not contain a symlink: ${organizerDirRel}`)
        return { ok: false, organizerRoot: organizerCursor, counts, errors, warnings }
      }
      if (!st.isDirectory()) {
        addError('INVALID_ORGANIZER_ROOT', organizerDirRel, `Organizer path is not a directory: ${organizerDirRel}`)
        return { ok: false, organizerRoot: organizerCursor, counts, errors, warnings }
      }
      if (dirHasPrivateMarker(organizerCursor)) {
        organizerSubtreePrivate = true
      }
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        organizerExists = false
        break
      }
      throw err
    }
  }

  const organizerAbs = path.resolve(realVault, ...organizerDirRel.split('/'))
  if (!organizerExists) {
    return { ok: true, organizerRoot: organizerAbs, counts, errors, warnings }
  }

  const knownIds = {
    purposes: new Set(),
    goals: new Set(),
    tacticals: new Set()
  }
  const loadedGoals = []
  const loadedTacticals = []

  for (const collection of ['purposes', 'goals', 'tacticals']) {
    const colRel = `${organizerDirRel}/${collection}`
    const colAbs = path.join(organizerAbs, collection)
    let colStat
    try {
      colStat = lstatSync(colAbs)
    } catch (err) {
      if (err && err.code === 'ENOENT') continue
      throw err
    }
    if (colStat.isSymbolicLink()) {
      addError('SYMLINK_FORBIDDEN', colRel, `Collection directory must not be a symlink: ${colRel}`)
      continue
    }
    if (!colStat.isDirectory()) {
      addError('INVALID_COLLECTION', colRel, `Collection path is not a directory: ${colRel}`)
      continue
    }

    const collectionPrivate = organizerSubtreePrivate || dirHasPrivateMarker(colAbs)
    const entries = readdirSync(colAbs).sort()
    for (const filename of entries) {
      if (filename.toLowerCase() === '.vlock-private' || filename === '.DS_Store') continue
      const fileRel = `${colRel}/${filename}`
      const fileAbs = path.join(colAbs, filename)
      const st = lstatSync(fileAbs)
      if (st.isSymbolicLink()) {
        addError('SYMLINK_FORBIDDEN', fileRel, `Organizer entry must not be a symlink: ${fileRel}`)
        continue
      }
      if (!st.isFile()) continue

      const parsed = parseEntityFilename(filename)
      if (!parsed) {
        if (filename.endsWith(JSON_SUFFIX) || filename.endsWith(LOCKED_SUFFIX)) {
          addError('INVALID_FILENAME', fileRel, `Filename does not match <safe-title>--<id>.json(.vlock): ${filename}`)
        }
        continue
      }

      if (knownIds[collection].has(parsed.id)) {
        addError('DUPLICATE_ID', fileRel, `Duplicate ${collection} ID '${parsed.id}'.`)
      } else {
        knownIds[collection].add(parsed.id)
      }

      if (parsed.encrypted || collectionPrivate) {
        // STRICT PRIVACY INVARIANT: Never open or read `.vlock` files or any file
        // inside a `.vlock-private` subtree.
        counts.locked += 1
        continue
      }

      counts[collection] += 1
      let obj
      try {
        obj = JSON.parse(readFileSync(fileAbs, 'utf8'))
      } catch {
        addError('MALFORMED_JSON', fileRel, 'File is not valid UTF-8 JSON.')
        continue
      }

      validateEntityObject(collection, obj, parsed, fileRel, addError, addWarning)
      if (isPlainObject(obj)) {
        if (collection === 'goals') loadedGoals.push({ obj, fileRel })
        if (collection === 'tacticals') loadedTacticals.push({ obj, fileRel })
      }
    }
  }

  for (const { obj, fileRel } of loadedGoals) {
    if (typeof obj.purposeId === 'string' && !knownIds.purposes.has(obj.purposeId)) {
      addError('BROKEN_PARENT_LINK', fileRel, `Goal references missing purposeId '${obj.purposeId}'.`)
    }
  }
  for (const { obj, fileRel } of loadedTacticals) {
    if (typeof obj.strategicGoalId === 'string' && !knownIds.goals.has(obj.strategicGoalId)) {
      addError(
        'BROKEN_PARENT_LINK',
        fileRel,
        `Tactical references missing strategicGoalId '${obj.strategicGoalId}'.`
      )
    }
  }

  if (!organizerSubtreePrivate) {
    validateActivityLog(organizerAbs, organizerDirRel, addError)
  }

  return {
    ok: errors.length === 0,
    organizerRoot: organizerAbs,
    counts,
    errors,
    warnings
  }
}

function parseCliArgs(argv) {
  let vaultDir = null
  let organizerDir = DEFAULT_ORGANIZER_DIR
  let jsonOutput = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--organizer-dir') {
      organizerDir = argv[++i]
      if (!organizerDir) throw new Error('Missing value for --organizer-dir')
    } else if (arg === '--json') {
      jsonOutput = true
    } else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node validate-organizer.mjs <vault-dir> [--organizer-dir organizer] [--json]')
      process.exit(0)
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown option: ${arg}`)
    } else if (!vaultDir) {
      vaultDir = arg
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`)
    }
  }
  if (!vaultDir) {
    throw new Error('Usage: node validate-organizer.mjs <vault-dir> [--organizer-dir organizer] [--json]')
  }
  return { vaultDir, organizerDir, jsonOutput }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { vaultDir, organizerDir, jsonOutput } = parseCliArgs(process.argv.slice(2))
    const result = validateOrganizer(vaultDir, { organizerDir })
    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2))
    } else {
      console.log(
        `Organizer validation: ${result.ok ? 'OK' : 'FAILED'} ` +
          `(purposes=${result.counts.purposes}, goals=${result.counts.goals}, ` +
          `tacticals=${result.counts.tacticals}, locked=${result.counts.locked})`
      )
      for (const err of result.errors) {
        console.error(`  ERROR [${err.code}] ${err.file}: ${err.message}`)
      }
      for (const warn of result.warnings) {
        console.warn(`  WARN  [${warn.code}] ${warn.file}: ${warn.message}`)
      }
    }
    process.exit(result.ok ? 0 : 1)
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}
