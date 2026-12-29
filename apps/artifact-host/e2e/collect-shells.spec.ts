/**
 * The script of the host's `pack-shells` target, run as the target runs it on directories of the suite's own: one shell from each demo,
 * a demo packed at several versions, a destination an earlier run filled, and a demo that packed nothing.
 *
 * @module service-artifact-host/e2e/collect-shells
 */

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir, writeTree } from '@hyperfrontend/testing/fs'

/** The script, as the target names it. */
const SCRIPT = fileURLToPath(new URL('../scripts/collect-shells.mjs', import.meta.url))

/** How a run of the script ended. */
interface Collected {
  /** Its exit code. */
  readonly code: number | null
  /** What it wrote for whoever ran it. */
  readonly said: string
  /** The files the destination holds afterwards; none when it does not exist. */
  readonly held: string[]
}

/**
 * Hashes text as the script hashes a tarball.
 *
 * @param text - The tarball's bytes, as the suite wrote them.
 * @returns The SHA-256 in hexadecimal.
 */
function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

describe('the script of the pack-shells target', () => {
  const temp = useTempDir({ prefix: 'collect-shells-' })

  /**
   * Writes files below the temporary directory and runs the script on its `shells` directory and the packed directories named.
   *
   * @param files - Every file, by its path below the temporary directory.
   * @param packed - The packed directories, by name below the temporary directory.
   * @returns How the run ended and what the destination holds.
   */
  function collect(files: Readonly<Record<string, string>>, packed: readonly string[]): Collected {
    writeTree(temp.path, { 'clock/notes.txt': 'no shell', 'heartbeat/notes.txt': 'no shell', ...files })
    const destination = join(temp.path, 'shells')
    const run = spawnSync(process.execPath, [SCRIPT, destination, ...packed.map((name) => join(temp.path, name))], { encoding: 'utf8' })
    return { code: run.status, said: `${run.stdout}${run.stderr}`, held: existsSync(destination) ? readdirSync(destination).sort() : [] }
  }

  it('gathers the shell each demo packed, and says each with the digest of its tarball', () => {
    expect(
      collect(
        {
          'clock/hyperfrontend-demo-clock-shell-0.3.0.tgz': 'clock',
          'heartbeat/hyperfrontend-demo-heartbeat-shell-0.2.0.tgz': 'heartbeat',
        },
        ['clock', 'heartbeat']
      )
    ).toEqual({
      code: 0,
      said: [
        `packed demo-clock-shell@0.3.0, tarball sha256 ${sha256('clock')}\n`,
        `packed demo-heartbeat-shell@0.2.0, tarball sha256 ${sha256('heartbeat')}\n`,
      ].join(''),
      held: ['hyperfrontend-demo-clock-shell-0.3.0.tgz', 'hyperfrontend-demo-heartbeat-shell-0.2.0.tgz'],
    })
  })

  it('takes the highest version of a demo packed at several, by its numbers', () => {
    expect(
      collect(
        {
          'clock/hyperfrontend-demo-clock-shell-0.3.0.tgz': 'first',
          'clock/hyperfrontend-demo-clock-shell-0.10.0.tgz': 'highest',
          'clock/hyperfrontend-demo-clock-shell-0.9.1.tgz': 'between',
        },
        ['clock']
      ).held
    ).toEqual(['hyperfrontend-demo-clock-shell-0.10.0.tgz'])
  })

  it('copies the packed bytes as they are', () => {
    collect({ 'clock/hyperfrontend-demo-clock-shell-0.4.0.tgz': 'the packed bytes' }, ['clock'])
    expect(readFileSync(join(temp.path, 'shells', 'hyperfrontend-demo-clock-shell-0.4.0.tgz'), 'utf8')).toBe('the packed bytes')
  })

  it('leaves nothing of an earlier run in the destination', () => {
    expect(
      collect(
        {
          'shells/hyperfrontend-demo-clock-shell-0.3.0.tgz': 'an earlier run',
          'shells/hyperfrontend-demo-koi-pond-shell-0.2.0.tgz': 'an earlier run',
          'clock/hyperfrontend-demo-clock-shell-0.4.0.tgz': 'this run',
        },
        ['clock']
      ).held
    ).toEqual(['hyperfrontend-demo-clock-shell-0.4.0.tgz'])
  })

  it('exits 1 for a demo that packed no shell, says which directory, and gathers nothing', () => {
    expect(collect({ 'clock/hyperfrontend-demo-clock-shell-0.4.0.tgz': 'packed' }, ['clock', 'heartbeat'])).toEqual({
      code: 1,
      said: `no packed shell in ${join(temp.path, 'heartbeat')}: run the demo's pack-shell target first\n`,
      held: [],
    })
  })

  it('exits 1 for a packed directory that does not exist', () => {
    expect(collect({}, ['never-packed'])).toMatchObject({
      code: 1,
      said: expect.stringContaining(`no packed shell in ${join(temp.path, 'never-packed')}`),
    })
  })

  it('exits 2 and says how it is run when no packed directory is named', () => {
    expect(collect({}, [])).toEqual({ code: 2, said: expect.stringContaining('usage: collect-shells.mjs <destination>'), held: [] })
  })
})
