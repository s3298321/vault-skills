import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

const REPO_ROOT = path.resolve(import.meta.dirname, '..')
const SKILLS_ROOT = path.join(REPO_ROOT, 'skills')

const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const FORBIDDEN_HARNESS_RE =
  /\b(?:piframe|pifenc|piflock|pifprivate|organizer_list)\b|\borganizer_create_|\.pi\/|\.piframe\//i

function parseFrontmatter(raw) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw)
  assert.ok(match, 'SKILL.md must begin with YAML frontmatter delimited by ---')
  const fields = {}
  let currentKey = null
  let blockLines = []

  const flush = () => {
    if (currentKey && blockLines.length > 0) {
      fields[currentKey] = blockLines.join(' ').trim()
    }
    currentKey = null
    blockLines = []
  }

  for (const line of match[1].split(/\r?\n/u)) {
    if (currentKey && (/^\s+/u.test(line) || line.trim() === '')) {
      if (line.trim()) blockLines.push(line.trim())
      continue
    }
    flush()
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/u.exec(line)
    if (!kv) continue
    const [, key, rawVal] = kv
    const trimmed = rawVal.trim()
    if (trimmed === '|' || trimmed === '>' || trimmed === '|-' || trimmed === '>-') {
      currentKey = key
      blockLines = []
    } else if (
      (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))
    ) {
      fields[key] = trimmed.slice(1, -1)
    } else {
      fields[key] = trimmed
    }
  }
  flush()
  return fields
}

function collectAllFiles(dir) {
  const results = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectAllFiles(fullPath))
    } else if (entry.isFile()) {
      results.push(fullPath)
    }
  }
  return results
}

test('every skill directory has valid agentskills.io SKILL.md frontmatter', () => {
  assert.ok(existsSync(SKILLS_ROOT), 'skills/ directory must exist')
  const skillDirs = readdirSync(SKILLS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()

  assert.ok(skillDirs.includes('vault-lock'), 'skills/vault-lock must exist')

  for (const dirName of skillDirs) {
    const skillMdPath = path.join(SKILLS_ROOT, dirName, 'SKILL.md')
    assert.ok(existsSync(skillMdPath), `Missing SKILL.md in skills/${dirName}`)

    const raw = readFileSync(skillMdPath, 'utf8')
    const fm = parseFrontmatter(raw)

    assert.equal(fm.name, dirName, `Frontmatter name must match directory name '${dirName}'`)
    assert.match(fm.name, SKILL_NAME_RE, `Skill name '${fm.name}' must be lowercase hyphenated`)
    assert.ok(fm.name.length <= 64, `Skill name '${fm.name}' must be <= 64 chars`)
    assert.equal(typeof fm.description, 'string', `Skill '${dirName}' must have a description`)
    assert.ok(fm.description.length > 0, `Skill '${dirName}' description must not be empty`)
    assert.ok(
      fm.description.length <= 1024,
      `Skill '${dirName}' description must be <= 1024 chars (got ${fm.description.length})`
    )
  }
})

test('FORBIDDEN_HARNESS_RE catches organizer_create_* and all banned harness tokens', () => {
  for (const sample of [
    'piframe',
    'pifenc',
    'piflock',
    'pifprivate',
    'organizer_create_goal',
    'organizer_create_tactical',
    'organizer_list',
    '.pi/settings.json',
    '.piframe/settings.json'
  ]) {
    assert.match(sample, FORBIDDEN_HARNESS_RE, `Expected FORBIDDEN_HARNESS_RE to match '${sample}'`)
  }
})

test('skills/ contains zero harness-specific references', () => {
  assert.ok(existsSync(SKILLS_ROOT), 'skills/ directory must exist')
  const files = collectAllFiles(SKILLS_ROOT)
  assert.ok(files.length > 0, 'skills/ must contain files')

  for (const filePath of files) {
    const content = readFileSync(filePath, 'utf8')
    const match = FORBIDDEN_HARNESS_RE.exec(content)
    assert.equal(
      match,
      null,
      `Forbidden harness-specific reference '${match?.[0]}' found in ${path.relative(REPO_ROOT, filePath)}`
    )
  }
})

test('skills/ contains zero deprecated organizer folder names or activity.jsonl references', () => {
  const files = collectAllFiles(SKILLS_ROOT)
  const forbidden = /\bactivity\.jsonl\b|organizer\/goals\b|organizer\/tacticals\b|\btacticals\b|--organizer-dir\b/i
  for (const filePath of files) {
    const content = readFileSync(filePath, 'utf8')
    const match = forbidden.exec(content)
    assert.equal(
      match,
      null,
      `Deprecated organizer reference '${match?.[0]}' found in ${path.relative(REPO_ROOT, filePath)}`
    )
  }
})

test('vault-lock enforces human-only privacy boundary with no scripts directory', () => {
  const vaultLockDir = path.join(SKILLS_ROOT, 'vault-lock')
  const scriptsDir = path.join(vaultLockDir, 'scripts')
  assert.equal(existsSync(scriptsDir), false, 'skills/vault-lock/scripts must NOT exist')

  const skillMd = readFileSync(path.join(vaultLockDir, 'SKILL.md'), 'utf8')
  assert.match(skillMd, /\.vlock-vault/u)
  assert.match(skillMd, /\.vlock-private/u)
  assert.match(skillMd, /\.vlock\b/u)
  assert.match(skillMd, /never.*decrypt/iu)
  assert.match(skillMd, /password|passphrase/iu)
  assert.match(skillMd, /recursive|ancestor|subtree/iu)
  assert.match(skillMd, /filenames?.*titles?|titles?.*filenames?/iu)

  const formatMdPath = path.join(vaultLockDir, 'references', 'format.md')
  assert.ok(existsSync(formatMdPath) && statSync(formatMdPath).isFile(), 'references/format.md must exist')
  const formatMd = readFileSync(formatMdPath, 'utf8')

  for (const token of [
    '56 4C 4F 43 4B 00 00 01',
    'vlock-vault',
    'vlock-folder',
    'vlock:file:v1',
    '131072',
    'HKDF-SHA-512',
    'AES-256-GCM',
    'headerAad'
  ]) {
    assert.ok(formatMd.includes(token), `references/format.md must specify normative token '${token}'`)
  }
})

test('vault-organizer restricts journal writes to explicit requests and directs agent notes to .kb/ or workspace/', () => {
  const skillMd = readFileSync(path.join(SKILLS_ROOT, 'vault-organizer', 'SKILL.md'), 'utf8')
  assert.match(skillMd, /Do NOT write, append, update, or delete journal entries unless the user explicitly asks/iu)
  assert.match(skillMd, /\.kb\/[\s\S]*workspace\/<project>\//u)
  assert.doesNotMatch(skillMd, /always log pivot rationale in the Strategic Goal's journal/iu)
  assert.doesNotMatch(skillMd, /unless the absence of it is explained in its journal/iu)
  assert.doesNotMatch(skillMd, /log brief progress entries on active Strategic Goals/iu)
})

test('vault-organizer specifies that result stays empty until closed and planned outcomes belong in definition/objective', () => {
  const skillMd = readFileSync(path.join(SKILLS_ROOT, 'vault-organizer', 'SKILL.md'), 'utf8')
  const schemaMd = readFileSync(path.join(SKILLS_ROOT, 'vault-organizer', 'references', 'schema.md'), 'utf8')

  assert.match(skillMd, /Leave empty \(`""`\) while the goal is active/u)
  assert.match(skillMd, /Leave empty \(`""`\) while the goal is open\/active/u)
  assert.match(skillMd, /done, cancelled,.*closed/iu)
  assert.doesNotMatch(skillMd, /\*\*Result:\*\*\s*Observable, verifiable finish condition/iu)
  assert.doesNotMatch(schemaMd, /"result":\s*"Timed 10K run under 50:00\."/u)
  assert.doesNotMatch(schemaMd, /Measurable finish condition or achieved outcome/iu)
})
