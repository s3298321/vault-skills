#!/usr/bin/env node
/**
 * Idempotent vault directory and starter AGENTS.md initializer.
 * Zero external dependencies — Node.js >= 20 ESM.
 *
 * Usage:
 *   node init-vault.mjs <vault-dir>
 */

import { existsSync, lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ORGANIZER_DIR = 'organizer'

const STARTER_AGENTS_MD = `# Vault Guide

This directory is a personal vault following the \`vault-organizer\` structure.

## Core Folders

- \`.kb/\` — General cross-project knowledge base (durable notes and references not tied to one project).
- \`documents/\` — Persistent reusable documents (administrative PDFs, records, contracts, statements).
- \`temp/\` — Temporary files and disposable drafts.
- \`workspace/\` — Active projects, issues, and initiatives (one folder per topic, lowercase-hyphenated, <= 5 words; keep \`AGENTS.md\` and optional \`MEMORY.md\` inside each project). Retired projects live in \`workspace/_archive/\`.
- \`organizer/\` — Structured personal planning entities (\`purposes/\`, \`strategic-goals/\`, \`tactical-goals/\`).

## Custom Folders

*(Optionally document any additional vault-specific top-level folders here.)*
`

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

export function initVault(vaultDir) {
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

  const requiredDirs = [
    '.kb',
    'documents',
    'temp',
    'workspace',
    'workspace/_archive',
    ORGANIZER_DIR,
    `${ORGANIZER_DIR}/purposes`,
    `${ORGANIZER_DIR}/strategic-goals`,
    `${ORGANIZER_DIR}/tactical-goals`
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
    writeFileSync(agentsAbs, STARTER_AGENTS_MD, 'utf8')
    created.push(agentsRel)
  }

  return { created, existing }
}

function parseCliArgs(argv) {
  let vaultDir = null
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '-h' || arg === '--help') {
      console.log('Usage: node init-vault.mjs <vault-dir>')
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
    throw new Error('Usage: node init-vault.mjs <vault-dir>')
  }
  return { vaultDir }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { vaultDir } = parseCliArgs(process.argv.slice(2))
    const result = initVault(vaultDir)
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
