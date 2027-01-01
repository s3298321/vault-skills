#!/usr/bin/env node
/**
 * Idempotent vault directory and starter AGENTS.md initializer.
 * Zero external dependencies — Node.js >= 20 ESM.
 *
 * Usage:
 *   node init-vault.mjs <vault-dir> [--organizer-dir organizer]
 */

import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_ORGANIZER_DIR = 'organizer'

const STARTER_AGENTS_MD = `# Vault Guide

This directory is a personal vault following the \`vault-organizer\` structure.

## Core Folders

- \`.kb/\` — General cross-project knowledge base (durable notes and references not tied to one project).
- \`documents/\` — Persistent reusable documents (administrative PDFs, records, contracts, statements).
- \`temp/\` — Temporary files and disposable drafts safe to lose (not synced).
- \`workspace/\` — Active projects, issues, and initiatives (one folder per topic, lowercase-hyphenated, <= 5 words; keep \`AGENTS.md\` and optional \`MEMORY.md\` inside each project). Retired projects live in \`workspace/_archive/\`.
- \`organizer/\` — Structured personal planning entities (\`purposes/\`, \`goals/\`, \`tacticals/\`, optional \`activity.jsonl\`).

## Custom Folders

*(Document any additional vault-specific top-level folders here, such as a private \`journal/\` directory.)*
`

function normalizeRelSubdir(raw, flagName) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error(`${flagName} must be a non-empty relative path.`)
  }
  if (raw.includes('\0') || path.isAbsolute(raw)) {
    throw new Error(`${flagName} must be a safe relative path inside the vault: ${raw}`)
  }
  const parts = raw
    .trim()
    .replaceAll('\\', '/')
    .split('/')
    .filter((seg) => seg !== '' && seg !== '.')
  if (parts.length === 0 || parts.includes('..')) {
    throw new Error(`${flagName} must not traverse outside the vault: ${raw}`)
  }
  return parts.join('/')
}

function assertNotSymlinkAndContained(realRoot, targetAbs, relLabel) {
  const segments = relLabel.split('/')
  let cursor = realRoot
  for (const seg of segments) {
    cursor = path.join(cursor, seg)
    if (!existsSync(cursor)) {
      // Check dangling symlink via lstatSync
      try {
        const lst = lstatSync(cursor)
        if (lst.isSymbolicLink()) {
          throw new Error(`Refusing symlink path inside vault: ${relLabel}`)
        }
      } catch (err) {
        if (err && err.code === 'ENOENT') break
        throw err
      }
      break
    }
    const lst = lstatSync(cursor)
    if (lst.isSymbolicLink()) {
      throw new Error(`Refusing symlink path inside vault: ${relLabel}`)
    }
    const resolved = realpathSync(cursor)
    if (resolved !== realRoot && !resolved.startsWith(`${realRoot}${path.sep}`)) {
      throw new Error(`Path escapes vault root: ${relLabel}`)
    }
  }
  if (targetAbs !== realRoot && !targetAbs.startsWith(`${realRoot}${path.sep}`)) {
    throw new Error(`Path escapes vault root: ${relLabel}`)
  }
}

export function initVault(vaultDir, options = {}) {
  if (typeof vaultDir !== 'string' || !vaultDir.trim()) {
    throw new Error('vaultDir is required.')
  }
  const resolvedInput = path.resolve(vaultDir)
  let rootExists = false
  try {
    const rootStat = lstatSync(resolvedInput)
    rootExists = true
    if (rootStat.isSymbolicLink()) {
      throw new Error(`Refusing symlinked vault root: ${vaultDir}`)
    }
    if (!rootStat.isDirectory()) {
      throw new Error(`Vault root is not a directory: ${vaultDir}`)
    }
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err
  }

  if (!rootExists) {
    mkdirSync(resolvedInput, { recursive: true })
  }
  const realRoot = realpathSync(resolvedInput)

  const organizerDir = normalizeRelSubdir(options.organizerDir ?? DEFAULT_ORGANIZER_DIR, '--organizer-dir')
  const requiredDirs = [
    '.kb',
    'documents',
    'temp',
    'workspace',
    'workspace/_archive',
    organizerDir,
    `${organizerDir}/purposes`,
    `${organizerDir}/goals`,
    `${organizerDir}/tacticals`
  ]

  const created = []
  const existing = []

  for (const rel of requiredDirs) {
    const targetAbs = path.resolve(realRoot, ...rel.split('/'))
    assertNotSymlinkAndContained(realRoot, targetAbs, rel)
    if (existsSync(targetAbs)) {
      const st = lstatSync(targetAbs)
      if (!st.isDirectory()) {
        throw new Error(`Expected directory at ${rel}, found non-directory.`)
      }
      existing.push(rel)
    } else {
      mkdirSync(targetAbs, { recursive: true })
      created.push(rel)
    }
  }

  const agentsRel = 'AGENTS.md'
  const agentsAbs = path.join(realRoot, agentsRel)
  assertNotSymlinkAndContained(realRoot, agentsAbs, agentsRel)
  if (existsSync(agentsAbs)) {
    existing.push(agentsRel)
  } else {
    const content =
      organizerDir === DEFAULT_ORGANIZER_DIR
        ? STARTER_AGENTS_MD
        : STARTER_AGENTS_MD.replaceAll('`organizer/`', `\`${organizerDir}/\``)
    writeFileSync(agentsAbs, content, 'utf8')
    created.push(agentsRel)
  }

  return { created, existing }
}

function parseCliArgs(argv) {
  let vaultDir = null
  let organizerDir = DEFAULT_ORGANIZER_DIR
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--organizer-dir') {
      organizerDir = argv[++i]
      if (!organizerDir) throw new Error('Missing value for --organizer-dir')
    } else if (arg === '-h' || arg === '--help') {
      console.log('Usage: node init-vault.mjs <vault-dir> [--organizer-dir organizer]')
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
    throw new Error('Usage: node init-vault.mjs <vault-dir> [--organizer-dir organizer]')
  }
  return { vaultDir, organizerDir }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { vaultDir, organizerDir } = parseCliArgs(process.argv.slice(2))
    const result = initVault(vaultDir, { organizerDir })
    if (result.created.length > 0) {
      console.log('Created:')
      for (const rel of result.created) console.log(`  + ${rel}`)
    }
    if (result.existing.length > 0) {
      console.log('Already present:')
      for (const rel of result.existing) console.log(`  = ${rel}`)
    }
  } catch (err) {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}
