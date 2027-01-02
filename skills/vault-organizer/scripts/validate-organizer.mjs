#!/usr/bin/env node
/**
 * Deterministic organizer integrity validator for vault-organizer.
 * Zero external dependencies — Node.js >= 20 ESM.
 *
 * PRIVACY INVARIANT: Never opens or reads `.vlock` files. Locked entity IDs are
 * parsed strictly from `<safe-title>--<id>.json.vlock` filenames.
 *
 * Usage:
 *   node validate-organizer.mjs <vault-dir> [--json]
 */

import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ORGANIZER_DIR = 'organizer'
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
const VALID_TACTICAL_GOAL_STATES = new Set([
  'requires_action',
  'action_planned',
  'requires_routine',
  'waiting',
  'benched',
  'done'
])
const VALID_ACTION_STATUSES = new Set(['planned', 'done', 'cancelled'])
const VALID_ROUTINE_STATUSES = new Set(['ongoing', 'stopped'])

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

function validateRoutinesArray(routines, relFile, addError) {
  if (!Array.isArray(routines)) {
    addError('INVALID_FIELD', relFile, '`routines` must be an array.')
    return
  }
  for (let i = 0; i < routines.length; i++) {
    const routine = routines[i]
    if (!isPlainObject(routine)) {
      addError('INVALID_FIELD', relFile, `\`routines[${i}]\` must be an object.`)
      continue
    }
    if (typeof routine.id !== 'string' || !routine.id.trim()) {
      addError('INVALID_FIELD', relFile, `\`routines[${i}].id\` must be a non-empty string.`)
    }
    if (typeof routine.label !== 'string' || !routine.label.trim()) {
      addError('INVALID_FIELD', relFile, `\`routines[${i}].label\` must be a non-empty string.`)
    }
    if (routine.endDate !== null && !isValidDateOnly(routine.endDate)) {
      addError(
        'INVALID_FIELD',
        relFile,
        `\`routines[${i}].endDate\` must be null or a valid YYYY-MM-DD date.`
      )
    }
    if (!VALID_ROUTINE_STATUSES.has(routine.status)) {
      addError('INVALID_FIELD', relFile, `\`routines[${i}].status\` must be ongoing or stopped.`)
    }
    if (!isValidIsoTimestamp(routine.createdAt)) {
      addError('INVALID_FIELD', relFile, `\`routines[${i}].createdAt\` must be an ISO-8601 timestamp.`)
    }
    if (!isValidIsoTimestamp(routine.updatedAt)) {
      addError('INVALID_FIELD', relFile, `\`routines[${i}].updatedAt\` must be an ISO-8601 timestamp.`)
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
  } else if (collection === 'strategic-goals') {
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
  } else if (collection === 'tactical-goals') {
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
    if (!VALID_TACTICAL_GOAL_STATES.has(obj.state)) {
      addError('INVALID_FIELD', relFile, `Invalid tactical goal \`state\`: ${String(obj.state)}.`)
    }
    validateAssociationsArray(obj.associations, relFile, addError)
    validateActionsArray(obj.actions, relFile, addError)
    if (obj.routines !== undefined) {
      validateRoutinesArray(obj.routines, relFile, addError)
    }
  }
}

export function validateOrganizer(vaultDir) {
  const organizerDirRel = ORGANIZER_DIR
  const resolvedVault = path.resolve(vaultDir)
  const errors = []
  const warnings = []
  const counts = { purposes: 0, strategicGoals: 0, tacticalGoals: 0, locked: 0 }
  const countKeys = {
    purposes: 'purposes',
    'strategic-goals': 'strategicGoals',
    'tactical-goals': 'tacticalGoals'
  }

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

  const organizerAbs = path.join(realVault, organizerDirRel)
  try {
    const st = lstatSync(organizerAbs)
    if (st.isSymbolicLink()) {
      addError('SYMLINK_FORBIDDEN', organizerDirRel, `Organizer path must not be a symlink: ${organizerDirRel}`)
      return { ok: false, organizerRoot: organizerAbs, counts, errors, warnings }
    }
    if (!st.isDirectory()) {
      addError('INVALID_ORGANIZER_ROOT', organizerDirRel, `Organizer path is not a directory: ${organizerDirRel}`)
      return { ok: false, organizerRoot: organizerAbs, counts, errors, warnings }
    }
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { ok: true, organizerRoot: organizerAbs, counts, errors, warnings }
    }
    throw err
  }

  const knownIds = {
    purposes: new Set(),
    'strategic-goals': new Set(),
    'tactical-goals': new Set()
  }
  const loadedStrategicGoals = []
  const loadedTacticalGoals = []

  for (const collection of ['purposes', 'strategic-goals', 'tactical-goals']) {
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

      if (parsed.encrypted) {
        // STRICT PRIVACY INVARIANT: Never open or read `.vlock` files.
        counts.locked += 1
        continue
      }

      counts[countKeys[collection]] += 1
      let obj
      try {
        obj = JSON.parse(readFileSync(fileAbs, 'utf8'))
      } catch {
        addError('MALFORMED_JSON', fileRel, 'File is not valid UTF-8 JSON.')
        continue
      }

      validateEntityObject(collection, obj, parsed, fileRel, addError, addWarning)
      if (isPlainObject(obj)) {
        if (collection === 'strategic-goals') loadedStrategicGoals.push({ obj, fileRel })
        if (collection === 'tactical-goals') loadedTacticalGoals.push({ obj, fileRel })
      }
    }
  }

  for (const { obj, fileRel } of loadedStrategicGoals) {
    if (typeof obj.purposeId === 'string' && !knownIds.purposes.has(obj.purposeId)) {
      addError('BROKEN_PARENT_LINK', fileRel, `Strategic goal references missing purposeId '${obj.purposeId}'.`)
    }
  }
  for (const { obj, fileRel } of loadedTacticalGoals) {
    if (typeof obj.strategicGoalId === 'string' && !knownIds['strategic-goals'].has(obj.strategicGoalId)) {
      addError(
        'BROKEN_PARENT_LINK',
        fileRel,
        `Tactical goal references missing strategicGoalId '${obj.strategicGoalId}'.`
      )
    }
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
  let jsonOutput = false
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--json') {
      jsonOutput = true
    } else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node validate-organizer.mjs <vault-dir> [--json]')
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
    throw new Error('Usage: node validate-organizer.mjs <vault-dir> [--json]')
  }
  return { vaultDir, jsonOutput }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { vaultDir, jsonOutput } = parseCliArgs(process.argv.slice(2))
    const result = validateOrganizer(vaultDir)
    if (jsonOutput) {
      console.log(JSON.stringify(result, null, 2))
    } else {
      console.log(
        `Organizer validation: ${result.ok ? 'OK' : 'FAILED'} ` +
          `(purposes=${result.counts.purposes}, strategic-goals=${result.counts.strategicGoals}, ` +
          `tactical-goals=${result.counts.tacticalGoals}, locked=${result.counts.locked})`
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
