#!/usr/bin/env node
/**
 * Places the built @hyperfrontend/time-utils in a throwaway consumer outside the workspace and checks
 * what a consumer does with `sleep` on the running Node.js, with the entry resolved through `import`
 * and through `require`: a wait of a minute under a signal resolves `false` when the signal aborts
 * and leaves no timer that holds the process, a wait longer than one timer holds is still waiting
 * when its signal aborts, a wait with no signal resolves once its time has passed, and a list of
 * times mapped over `sleep`, which hands it an index where the signal goes, resolves every wait.
 * Plain JavaScript with no dependencies, so it runs on the package's floor release.
 *
 * The built package is copied into the consumer's `node_modules` where an install would put it,
 * because the npm that ships beside a current Node.js does not run on the floor release. That is
 * the same tree an install produces only while the package declares no dependencies, which the
 * first check holds it to.
 *
 * Usage, from the workspace root after `npx hf run lib-time-utils:build`:
 *
 *   node apps/package-e2e/time-utils/scripts/consumer-smoke.mjs
 */
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = resolve(fileURLToPath(new URL('.', import.meta.url)), '..', '..', '..', '..', 'dist', 'libs', 'utils', 'time')

// note: Well under the minute the cut wait asks for, so a timer the abort left behind keeps the process past it and fails every check.
const TIMEOUT_MS = 30_000

/** What each module system brings in. */
const KINDS = [
  { kind: 'import', file: 'sleep.mjs', prologue: ["import { sleep } from '@hyperfrontend/time-utils'"] },
  { kind: 'require', file: 'sleep.cjs', prologue: ["'use strict'", "const { sleep } = require('@hyperfrontend/time-utils')"] },
]

/** The consumer's program, the same under both module systems once its prologue has run. */
const PROGRAM = [
  'const cut = async () => {',
  '  const controller = new AbortController()',
  '  const waiting = sleep(60000, controller.signal)',
  '  setTimeout(() => controller.abort(), 20)',
  '  return { resolved: await waiting }',
  '}',
  '',
  'const long = async () => {',
  '  const controller = new AbortController()',
  '  const waiting = sleep(3000000000, controller.signal)',
  '  setTimeout(() => controller.abort(), 20)',
  '  return { resolved: await waiting }',
  '}',
  '',
  'const whole = async () => {',
  '  const started = Date.now()',
  '  await sleep(20)',
  '  return { waited: Date.now() - started >= 15 }',
  '}',
  '',
  'const mapped = async () => {',
  '  const started = Date.now()',
  '  const resolved = await Promise.all([10, 10].map(sleep))',
  '  return { count: resolved.length, waited: Date.now() - started >= 8 }',
  '}',
  '',
  'const main = async () => ({ cut: await cut(), long: await long(), whole: await whole(), mapped: await mapped() })',
  '',
  'main().then(',
  '  (results) => process.stdout.write(JSON.stringify(results)),',
  '  (error) => {',
  '    process.stderr.write(`${error && error.stack ? error.stack : error}\\n`)',
  '    process.exitCode = 1',
  '  }',
  ')',
]

/** Each part of the program's result: its key, what it shows, and what it must equal. */
const PARTS = [
  ['cut', 'resolves false from a wait of a minute when its signal aborts', { resolved: false }],
  ['long', 'holds a wait longer than one timer holds until its signal aborts', { resolved: false }],
  ['whole', 'resolves a wait with no signal once its time has passed', { waited: true }],
  ['mapped', 'resolves both waits of a list mapped over sleep', { count: 2, waited: true }],
]

/**
 * Reads what the consumer's program printed.
 *
 * @param run - The finished process
 * @returns The program's result by part, or nothing by any part when the process failed or printed no JSON
 */
const resultsOf = (run) => {
  try {
    return run.status === 0 ? JSON.parse(run.stdout) : {}
  } catch {
    return {}
  }
}

const root = mkdtempSync(join(tmpdir(), 'time-utils-smoke-'))
const failures = []

/**
 * Records a check.
 *
 * @param name - What was checked
 * @param passed - Whether it held
 * @param detail - What was seen, printed when it did not hold
 */
const check = (name, passed, detail) => {
  process.stdout.write(`${passed ? 'ok' : 'not ok'} - ${name}\n`)
  if (!passed) failures.push(`${name}: ${detail}`)
}

try {
  const manifest = JSON.parse(readFileSync(join(DIST, 'package.json'), 'utf8'))
  const declared = Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })
  check('the built package declares no dependencies', declared.length === 0, declared.join(', '))

  const consumer = join(root, 'consumer')
  mkdirSync(join(consumer, 'node_modules', '@hyperfrontend'), { recursive: true })
  writeFileSync(join(consumer, 'package.json'), '{ "name": "consumer", "version": "1.0.0", "private": true }\n')
  cpSync(DIST, join(consumer, 'node_modules', '@hyperfrontend', 'time-utils'), { recursive: true })

  for (const { kind, file, prologue } of KINDS) {
    writeFileSync(join(consumer, file), [...prologue, '', ...PROGRAM].join('\n'))
    const run = spawnSync(process.execPath, [file], { cwd: consumer, encoding: 'utf8', timeout: TIMEOUT_MS })
    const results = resultsOf(run)
    // note: A process that never ended by itself is killed at the timeout and has a signal where its status would be.
    const ending = `${run.status ?? run.signal} ${run.stderr || run.stdout}`
    for (const [part, name, expected] of PARTS) {
      const seen = JSON.stringify(results[part])
      check(`${kind} ${name}`, seen === JSON.stringify(expected), seen ?? ending)
    }
  }
} finally {
  // why: on Windows a child that ran in this directory can hold it for a moment after it ended, and a smoke whose checks passed must not fail on tidying up; what stays is in the temporary directory
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  } catch (error) {
    process.stderr.write(`could not remove ${root}: ${error instanceof Error ? error.message : String(error)}\n`)
  }
}

if (failures.length > 0) {
  process.stderr.write(`${failures.join('\n')}\n`)
  process.exitCode = 1
}
