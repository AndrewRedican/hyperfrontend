#!/usr/bin/env node
/**
 * Gather the shell each demo packed into one directory, which holds nothing else afterwards.
 *
 * The `pack-shells` target runs this once each demo's `pack-shell` has run. A demo's own directory keeps every version it was ever
 * packed at on this machine, so the highest one is taken, which is the one its `feature.config.ts` names: a version is only raised.
 * The destination is what the main run's `shells` job hands to its `artifact-host` job, and what the end-to-end suite publishes.
 *
 * Written as plain JavaScript with no dependencies.
 *
 * Usage:
 *
 *   node apps/artifact-host/scripts/collect-shells.mjs <destination> <packed directory> [packed directory ...]
 */
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** A shell's tarball: the host's name for it and the three numbers of its version. */
const SHELL = /^hyperfrontend-(demo-[a-z0-9-]+-shell)-([0-9]+)\.([0-9]+)\.([0-9]+)\.tgz$/

/**
 * Reads the shells of a directory.
 *
 * @param {string} directory - The directory.
 * @returns {{ file: string, name: string, version: number[] }[]} Each shell tarball it holds; none when it does not exist.
 */
function shellsOf(directory) {
  return (existsSync(directory) ? readdirSync(directory) : []).flatMap((file) => {
    const match = SHELL.exec(file)
    return match === null ? [] : [{ file, name: match[1], version: [Number(match[2]), Number(match[3]), Number(match[4])] }]
  })
}

/**
 * Orders two versions.
 *
 * @param {number[]} left - One version's three numbers.
 * @param {number[]} right - The other's.
 * @returns {number} Negative when the left is lower, positive when it is higher.
 */
function compareVersions(left, right) {
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

const [destination, ...sources] = process.argv.slice(2).map((path) => resolve(path))
if (destination === undefined || sources.length === 0) {
  process.stderr.write('usage: collect-shells.mjs <destination> <packed directory> [packed directory ...]\n')
  process.exit(2)
}
const taken = sources.map((directory) => ({
  directory,
  shell: shellsOf(directory)
    .sort((left, right) => compareVersions(left.version, right.version))
    .at(-1),
}))
const missing = taken.filter((entry) => entry.shell === undefined)
if (missing.length > 0) {
  // why: nothing is gathered when a demo packed nothing, so a run never publishes fewer shells than it was asked for without failing
  for (const entry of missing) {
    process.stderr.write(`no packed shell in ${entry.directory}: run the demo's pack-shell target first\n`)
  }
  process.exit(1)
}
// why: the destination is emptied, so it holds one version of each shell and no shell of an earlier run
rmSync(destination, { recursive: true, force: true })
mkdirSync(destination, { recursive: true })
for (const { directory, shell } of taken) {
  copyFileSync(join(directory, shell.file), join(destination, shell.file))
  const digest = createHash('sha256')
    .update(readFileSync(join(destination, shell.file)))
    .digest('hex')
  process.stdout.write(`packed ${shell.name}@${shell.version.join('.')}, tarball sha256 ${digest}\n`)
}
