/* lint-disable workspace/lib-require-jsdoc-example */
import type { GitRunner } from './run'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The refs of a repository as one read found them. */
export type RefsRead = RefsWithin | RefsPast

/** Refs within the bound, by name. */
export interface RefsWithin {
  /** Always `false`. */
  readonly overflow: false
  /** Each ref's object id, by name. */
  readonly refs: ReadonlyMap<string, string>
}

/** Refs past the bound. */
export interface RefsPast {
  /** Always `true`. */
  readonly overflow: true
  /** The refs read, or `null` past the read's own cap. */
  readonly count: number | null
}

/** One change of a ref: created when `before` is zeros, deleted when `after` is. */
export interface RefUpdate {
  /** The ref's full name. */
  readonly ref: string
  /** Its object id before. */
  readonly before: string
  /** Its object id after. */
  readonly after: string
}

// note: The most refs and bytes one read takes; past either, a repository is served by Git and not recorded ref by ref.
const MOST_READ = 100000
const READ_BYTES = 16777216

// note: The most refs a record keeps one by one.
export const MOST_RECORDED = 10000

/**
 * Reads a repository's refs: `for-each-ref` of every ref, at most 100,000 and 16 MiB, under 10 s.
 *
 * @param git - The Git runner.
 * @param id - The repository's id.
 * @param directory - Its directory.
 * @returns The refs, or the overflow with the count read (`null` past the read's own cap).
 */
export async function readRefs(git: Pick<GitRunner, 'run'>, id: string, directory: string): Promise<RefsRead> {
  const result = await git
    .run({
      args: ['--git-dir', directory, 'for-each-ref', '--format=%(objectname) %(refname)'],
      repository: id,
      timeoutMs: 10000,
      capBytes: READ_BYTES,
    })
    .catch((error: unknown) => {
      if (error instanceof Error && error.message === 'git-output-too-large') return null
      throw error
    })
  if (result === null) return freeze({ overflow: true, count: null })
  const lines = result.stdout
    .toString('utf8')
    .split(/\r?\n/)
    .filter((line) => line !== '')
  if (lines.length > MOST_READ) return freeze({ overflow: true, count: null })
  if (lines.length > MOST_RECORDED) return freeze({ overflow: true, count: lines.length })
  const refs = createMap<string, string>()
  for (const line of lines) {
    const space = line.indexOf(' ')
    refs.set(line.slice(space + 1), line.slice(0, space))
  }
  return freeze({ overflow: false, refs })
}

/**
 * Diffs the refs Forge recorded against the refs now: each difference is one update, zeros standing for an absent side.
 *
 * @param before - The refs recorded, by name.
 * @param after - The refs now.
 * @param zeros - As many `0` as the repository's object ids have characters.
 * @returns The updates, by ref name.
 */
export function diffRefs(
  before: Readonly<Record<string, string>>,
  after: ReadonlyMap<string, string>,
  zeros: string
): readonly RefUpdate[] {
  const updates: RefUpdate[] = []
  for (const [ref, id] of after) {
    const old = before[ref]
    if (old !== id) updates.push({ ref, before: old ?? zeros, after: id })
  }
  for (const ref of keys(before)) {
    if (!after.has(ref)) updates.push({ ref, before: before[ref] as string, after: zeros })
  }
  return updates.sort((left, right) => (left.ref < right.ref ? -1 : 1))
}

/**
 * Reads the length of a repository's object ids from its configuration: 32 bytes for a SHA-256 repository, 20 otherwise.
 *
 * @param directory - The repository's directory.
 * @returns 20 or 32.
 */
export function objectIdBytes(directory: string): number {
  return /objectformat\s*=\s*sha256/i.test(readFileSync(join(directory, 'config'), 'utf8')) ? 32 : 20
}
