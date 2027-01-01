import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { initVault } from '../skills/vault-organizer/scripts/init-vault.mjs'
import {
  isValidEntityId,
  parseEntityFilename,
  sanitizeFilenameTitle,
  validateOrganizer
} from '../skills/vault-organizer/scripts/validate-organizer.mjs'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')
const INIT_SCRIPT = path.join(REPO_ROOT, 'skills/vault-organizer/scripts/init-vault.mjs')
const VALIDATE_SCRIPT = path.join(REPO_ROOT, 'skills/vault-organizer/scripts/validate-organizer.mjs')

function makeTempDir(prefix = 'vault-org-test-') {
  return mkdtempSync(path.join(os.tmpdir(), prefix))
}

function writeJson(filePath, obj) {
  mkdirSync(path.dirname(filePath), { recursive: true })
  writeFileSync(filePath, `${JSON.stringify(obj, null, 2)}\n`, 'utf8')
}

function samplePurpose(overrides = {}) {
  return {
    id: 'pur_health',
    title: 'Health & Energy',
    definition: 'Maintain long-term physical and mental vitality.',
    status: 'active',
    journal: [
      {
        id: 'j_1',
        timestamp: '2027-01-01T08:00:00.000Z',
        text: 'Starting Q1 baseline review.'
      }
    ],
    private: false,
    createdAt: '2027-01-01T08:00:00.000Z',
    updatedAt: '2027-01-01T08:00:00.000Z',
    ...overrides
  }
}

function sampleGoal(overrides = {}) {
  return {
    id: 'gol_run10k',
    purposeId: 'pur_health',
    title: 'Run a 10K under 50 minutes',
    definition: 'Build aerobic base over 12 weeks.',
    result: 'Timed 10K completion under 50:00.',
    targetDate: '2027-04-01',
    status: 'active',
    journal: [],
    private: false,
    createdAt: '2027-01-01T08:05:00.000Z',
    updatedAt: '2027-01-01T08:05:00.000Z',
    ...overrides
  }
}

function sampleTactical(overrides = {}) {
  return {
    id: 'tac_plan',
    strategicGoalId: 'gol_run10k',
    title: 'Draft 12-week training schedule',
    objective: 'Write weekly mileage plan in workspace.',
    result: '',
    targetDate: '2027-01-10',
    state: 'requires_action',
    status: 'active',
    associations: [
      {
        id: 'assoc_1',
        source: 'filesystem',
        kind: 'folder',
        name: 'running-plan',
        reference: 'workspace/running-plan',
        addedAt: '2027-01-01T08:10:00.000Z'
      }
    ],
    actions: [
      {
        id: 'act_1',
        label: 'Pick baseline 5K test date',
        dueAt: '2027-01-03T09:00',
        status: 'planned',
        createdAt: '2027-01-01T08:10:00.000Z',
        updatedAt: '2027-01-01T08:10:00.000Z'
      }
    ],
    journal: [],
    private: false,
    createdAt: '2027-01-01T08:10:00.000Z',
    updatedAt: '2027-01-01T08:10:00.000Z',
    ...overrides
  }
}

test('initVault scaffolds all standard directories and starter AGENTS.md', () => {
  const dir = makeTempDir()
  try {
    const res = initVault(dir)
    for (const rel of [
      '.kb',
      'documents',
      'temp',
      'workspace',
      'workspace/_archive',
      'organizer/purposes',
      'organizer/goals',
      'organizer/tacticals',
      'AGENTS.md'
    ]) {
      assert.ok(existsSync(path.join(dir, rel)), `Expected ${rel} to exist`)
      assert.ok(res.created.includes(rel), `Expected ${rel} in created list`)
    }
    const agentsMd = readFileSync(path.join(dir, 'AGENTS.md'), 'utf8')
    assert.match(agentsMd, /\.kb/u)
    assert.match(agentsMd, /organizer/u)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('initVault is idempotent and never overwrites existing AGENTS.md', () => {
  const dir = makeTempDir()
  try {
    initVault(dir)
    const custom = '# My Custom Vault\nDo not overwrite me.\n'
    writeFileSync(path.join(dir, 'AGENTS.md'), custom, 'utf8')

    const res2 = initVault(dir)
    assert.deepEqual(res2.created, [])
    assert.ok(res2.existing.includes('AGENTS.md'))
    assert.equal(readFileSync(path.join(dir, 'AGENTS.md'), 'utf8'), custom)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('initVault supports custom organizerDir and rejects symlink vault/organizer paths', () => {
  const dir = makeTempDir()
  const outside = makeTempDir('vault-outside-')
  try {
    const res = initVault(dir, { organizerDir: 'planning' })
    assert.ok(existsSync(path.join(dir, 'planning/purposes')))
    assert.ok(existsSync(path.join(dir, 'planning/goals')))
    assert.ok(existsSync(path.join(dir, 'planning/tacticals')))
    assert.ok(res.created.includes('planning/tacticals'))

    // Reject symlinked organizer directory
    const symVault = makeTempDir('vault-sym-')
    try {
      symlinkSync(outside, path.join(symVault, 'organizer'))
      assert.throws(() => initVault(symVault), /symlink/iu)
    } finally {
      rmSync(symVault, { recursive: true, force: true })
    }

    // Reject symlinked vault root
    const linkRoot = path.join(outside, 'linked-vault')
    symlinkSync(dir, linkRoot)
    assert.throws(() => initVault(linkRoot), /symlink/iu)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

test('parseEntityFilename splits on last -- and preserves titles containing --', () => {
  const plain = parseEntityFilename('Q1 -- Focus--tac_1.json')
  assert.deepEqual(plain, { title: 'Q1 -- Focus', id: 'tac_1', encrypted: false })

  const locked = parseEntityFilename('Secret -- Item--gol_9.json.vlock')
  assert.deepEqual(locked, { title: 'Secret -- Item', id: 'gol_9', encrypted: true })

  assert.equal(parseEntityFilename('no-separator.json'), null)
  assert.equal(parseEntityFilename('Bad--bad..id.json'), null)
  assert.equal(sanitizeFilenameTitle('  ..Hello: World/Test?...  '), 'Hello World Test')
  assert.equal(isValidEntityId('tac_123.a-b'), true)
  assert.equal(isValidEntityId('bad--id'), false)
  assert.equal(isValidEntityId('bad..id'), false)
})

test('validateOrganizer accepts a valid planner tree with and without activity.jsonl', () => {
  const dir = makeTempDir()
  try {
    initVault(dir)
    const p = samplePurpose()
    const g = sampleGoal()
    const t = sampleTactical()
    writeJson(path.join(dir, 'organizer/purposes', `${sanitizeFilenameTitle(p.title)}--${p.id}.json`), p)
    writeJson(path.join(dir, 'organizer/goals', `${sanitizeFilenameTitle(g.title)}--${g.id}.json`), g)
    writeJson(path.join(dir, 'organizer/tacticals', `${sanitizeFilenameTitle(t.title)}--${t.id}.json`), t)

    const logEntry = {
      id: 'log_1',
      timestamp: '2027-01-01T08:10:00.000Z',
      actor: 'agent',
      action: 'created',
      entityType: 'tactical',
      entityId: t.id,
      entityTitle: t.title,
      summary: `Created Tactical Goal "${t.title}"`
    }
    writeFileSync(path.join(dir, 'organizer/activity.jsonl'), `${JSON.stringify(logEntry)}\n`, 'utf8')

    const resWithLog = validateOrganizer(dir)
    assert.equal(resWithLog.ok, true)
    assert.deepEqual(resWithLog.errors, [])
    assert.deepEqual(resWithLog.warnings, [])
    assert.deepEqual(resWithLog.counts, { purposes: 1, goals: 1, tacticals: 1, locked: 0 })

    // Removing optional activity.jsonl still passes
    rmSync(path.join(dir, 'organizer/activity.jsonl'))
    const resNoLog = validateOrganizer(dir)
    assert.equal(resNoLog.ok, true)
    assert.deepEqual(resNoLog.errors, [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('validateOrganizer catches schema, enum, date, duplicate ID, broken link, filename ID mismatch, and title drift', () => {
  const dir = makeTempDir()
  try {
    initVault(dir)
    // 1. Malformed JSON
    writeFileSync(path.join(dir, 'organizer/purposes/Broken--pur_bad.json'), '{not json', 'utf8')
    // 2. Valid purpose + title drift warning
    const p1 = samplePurpose({ id: 'pur_1', title: 'Renamed Purpose' })
    writeJson(path.join(dir, 'organizer/purposes/Old Title--pur_1.json'), p1)
    // 3. Duplicate ID across another purpose file
    writeJson(path.join(dir, 'organizer/purposes/Dup Purpose--pur_1.json'), samplePurpose({ id: 'pur_1', title: 'Dup Purpose' }))
    // 4. Goal with broken purposeId + invalid targetDate + filename ID mismatch
    const badGoal = sampleGoal({
      id: 'gol_actual',
      purposeId: 'pur_missing',
      targetDate: '2027-02-30',
      status: 'bogus'
    })
    writeJson(path.join(dir, 'organizer/goals/Bad Goal--gol_other.json'), badGoal)
    // 5. Tactical with invalid state, invalid action dueAt, broken strategicGoalId
    const badTac = sampleTactical({
      id: 'tac_bad',
      strategicGoalId: 'gol_missing',
      state: 'invalid_state',
      actions: [
        {
          id: 'act_bad',
          label: 'Broken dueAt',
          dueAt: 'not-a-date',
          status: 'unknown',
          createdAt: '2027-01-01T08:10:00.000Z',
          updatedAt: '2027-01-01T08:10:00.000Z'
        }
      ]
    })
    writeJson(path.join(dir, 'organizer/tacticals/Bad Tac--tac_bad.json'), badTac)

    const res = validateOrganizer(dir)
    assert.equal(res.ok, false)
    const errorCodes = new Set(res.errors.map((e) => e.code))
    assert.ok(errorCodes.has('MALFORMED_JSON'))
    assert.ok(errorCodes.has('DUPLICATE_ID'))
    assert.ok(errorCodes.has('FILENAME_ID_MISMATCH'))
    assert.ok(errorCodes.has('BROKEN_PARENT_LINK'))
    assert.ok(errorCodes.has('INVALID_FIELD'))
    assert.ok(res.warnings.some((w) => w.code === 'FILENAME_TITLE_DRIFT'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('validateOrganizer resolves .json.vlock parent IDs from filenames without reading file contents', () => {
  const dir = makeTempDir()
  const lockedPurposePath = path.join(dir, 'organizer/purposes/Private Life--pur_priv.json.vlock')
  try {
    initVault(dir)
    // Invalid UTF-8 + NUL binary payload; also mark unreadable to prove script never opens it
    writeFileSync(lockedPurposePath, Buffer.from([0x56, 0x4c, 0x4f, 0x43, 0x4b, 0x00, 0xff, 0xfe]))
    chmodSync(lockedPurposePath, 0o000)

    const g = sampleGoal({ id: 'gol_child', purposeId: 'pur_priv', title: 'Public Child Goal' })
    writeJson(path.join(dir, 'organizer/goals', `${sanitizeFilenameTitle(g.title)}--${g.id}.json`), g)

    const res = validateOrganizer(dir)
    assert.equal(res.ok, true, `Unexpected errors: ${JSON.stringify(res.errors)}`)
    assert.deepEqual(res.errors, [])
    assert.equal(res.counts.locked, 1)
    assert.equal(res.counts.goals, 1)
  } finally {
    try {
      chmodSync(lockedPurposePath, 0o600)
    } catch {
      // ignore
    }
    rmSync(dir, { recursive: true, force: true })
  }
})

test('validateOrganizer rejects symlinked planner directories and symlinked JSON files', () => {
  const dir = makeTempDir()
  const outside = makeTempDir('vault-outside-json-')
  try {
    initVault(dir)
    const outsideFile = path.join(outside, 'Escaped--tac_escape.json')
    writeJson(outsideFile, sampleTactical({ id: 'tac_escape', strategicGoalId: null, title: 'Escaped' }))
    symlinkSync(outsideFile, path.join(dir, 'organizer/tacticals/Escaped--tac_escape.json'))

    const res = validateOrganizer(dir)
    assert.equal(res.ok, false)
    assert.ok(res.errors.some((e) => e.code === 'SYMLINK_FORBIDDEN'))

    // Also reject symlinked collection directory
    const dir2 = makeTempDir()
    try {
      initVault(dir2)
      rmSync(path.join(dir2, 'organizer/goals'), { recursive: true, force: true })
      symlinkSync(outside, path.join(dir2, 'organizer/goals'))
      const res2 = validateOrganizer(dir2)
      assert.equal(res2.ok, false)
      assert.ok(res2.errors.some((e) => e.code === 'SYMLINK_FORBIDDEN'))
    } finally {
      rmSync(dir2, { recursive: true, force: true })
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(outside, { recursive: true, force: true })
  }
})

test('validateOrganizer validates activity.jsonl lines when present and fails on malformed lines', () => {
  const dir = makeTempDir()
  try {
    initVault(dir)
    writeFileSync(
      path.join(dir, 'organizer/activity.jsonl'),
      `${JSON.stringify({ id: 'l1', timestamp: '2027-01-01T00:00:00Z', actor: 'robot', action: 'bogus', entityType: 'tactical', entityId: 't1', entityTitle: 'T', summary: 'S' })}\nnot-json\n`,
      'utf8'
    )
    const res = validateOrganizer(dir)
    assert.equal(res.ok, false)
    assert.ok(res.errors.some((e) => e.code === 'INVALID_ACTIVITY_LOG'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('validateOrganizer respects .vlock-private recursively and never reads files inside private planner subtrees', () => {
  const dir = makeTempDir()
  const privatePurpose = path.join(dir, 'organizer/purposes/Secret Purpose--pur_sec.json')
  const privateLog = path.join(dir, 'organizer/activity.jsonl')
  try {
    initVault(dir)
    writeFileSync(path.join(dir, 'organizer/purposes/.VLOCK-PRIVATE'), '{"format":"vlock-folder","version":1}\n')
    writeFileSync(privatePurpose, '{"title":"DO NOT LEAK THIS SECRET", bad json')
    chmodSync(privatePurpose, 0o000)

    const g = sampleGoal({ id: 'gol_pub', purposeId: 'pur_sec', title: 'Public Goal Under Private Purpose' })
    writeJson(path.join(dir, 'organizer/goals', `${sanitizeFilenameTitle(g.title)}--${g.id}.json`), g)

    const res = validateOrganizer(dir)
    assert.equal(res.ok, true, `Unexpected errors: ${JSON.stringify(res.errors)}`)
    assert.equal(res.counts.locked, 1)
    assert.equal(res.counts.purposes, 0)
    assert.ok(!JSON.stringify(res).includes('DO NOT LEAK THIS SECRET'))

    // Also test .vlock-private on planner/ itself protects activity.jsonl and all collections
    writeFileSync(path.join(dir, 'organizer/.vlock-private'), '{"format":"vlock-folder","version":1}\n')
    writeFileSync(privateLog, 'unreadable secret activity log\n')
    chmodSync(privateLog, 0o000)

    const res2 = validateOrganizer(dir)
    assert.equal(res2.ok, true, `Unexpected errors when planner/ is private: ${JSON.stringify(res2.errors)}`)
    assert.equal(res2.counts.purposes, 0)
    assert.equal(res2.counts.goals, 0)
  } finally {
    for (const p of [privatePurpose, privateLog]) {
      try {
        chmodSync(p, 0o600)
      } catch {
        // ignore
      }
    }
    rmSync(dir, { recursive: true, force: true })
  }
})

test('validateOrganizer rejects rolled-over ISO timestamps, invalid offsets, and private: true on plaintext json', () => {
  const dir = makeTempDir()
  try {
    initVault(dir)
    const bad = samplePurpose({
      id: 'pur_ts',
      title: 'Bad Timestamps And Private',
      private: true,
      createdAt: '2027-02-30T12:00:00.000Z',
      updatedAt: '2027-01-01T12:00:00+29:99'
    })
    writeJson(
      path.join(dir, 'organizer/purposes', `${sanitizeFilenameTitle(bad.title)}--${bad.id}.json`),
      bad
    )

    const res = validateOrganizer(dir)
    assert.equal(res.ok, false)
    const messages = res.errors.map((e) => e.message).join('\n')
    assert.match(messages, /createdAt/u)
    assert.match(messages, /updatedAt/u)
    assert.match(messages, /private/u)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI exit codes and --json output work end-to-end', () => {
  const dir = makeTempDir()
  try {
    const initRun = spawnSync(process.execPath, [INIT_SCRIPT, dir], { encoding: 'utf8' })
    assert.equal(initRun.status, 0, initRun.stderr)

    const validRun = spawnSync(process.execPath, [VALIDATE_SCRIPT, dir, '--json'], { encoding: 'utf8' })
    assert.equal(validRun.status, 0, validRun.stderr)
    const parsedValid = JSON.parse(validRun.stdout)
    assert.equal(parsedValid.ok, true)

    writeFileSync(path.join(dir, 'organizer/tacticals/Bad--tac_x.json'), '{bad', 'utf8')
    const invalidRun = spawnSync(process.execPath, [VALIDATE_SCRIPT, dir, '--json'], { encoding: 'utf8' })
    assert.equal(invalidRun.status, 1)
    const parsedInvalid = JSON.parse(invalidRun.stdout)
    assert.equal(parsedInvalid.ok, false)
    assert.ok(parsedInvalid.errors.length > 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
