/**
 * Records which local reviews of the site are running, so each is listed and stopped by its own name and never by another's.
 *
 * @module lib/site-preview/registry
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isNaN, parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/** One running review, as it recorded itself. */
export interface ReviewRecord {
  /** The name it is listed and stopped by */
  readonly name: string
  /** The process serving it, the one a stop signals */
  readonly pid: number
  /** How the site is served: `dev` or `built` */
  readonly mode: string
  /** Every port it listens on, the one a reviewer opens first */
  readonly ports: readonly number[]
  /** The address a reviewer opens */
  readonly url: string
  /** The export it serves, for a built review */
  readonly exportDir?: string
  /** When it started, as an ISO time */
  readonly startedAt: string
}

/** Whether a process is running, by id. */
export type IsAlive = (pid: number) => boolean

/** A review name is used as a file name, so it keeps to letters, digits, dots, dashes and underscores. */
const NAME = /^[\w.-]+$/

/**
 * Whether a process is running: signal 0 reaches it, or reaches it and is refused because another user owns it.
 *
 * @param pid - The process id
 * @returns Whether it runs
 */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error: unknown) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Check that a review name can be recorded.
 *
 * @param name - The name a reviewer gave the review
 * @returns The same name, once it is safe as a file name
 * @throws {Error} When it holds anything but letters, digits, dots, dashes and underscores
 */
export function reviewName(name: string): string {
  if (!NAME.test(name) || name.startsWith('.'))
    throw createError(`A review name keeps to letters, digits, dots, dashes and underscores, and ${name} does not.`)
  return name
}

/**
 * The reviews still running, each record of one that stopped without saying so removed on the way.
 *
 * @param directory - Where the records are kept
 * @param isAlive - Whether a process is running
 * @returns The records, by name
 */
export function runningReviews(directory: string, isAlive: IsAlive = processAlive): ReviewRecord[] {
  if (!existsSync(directory)) return []
  const running: ReviewRecord[] = []
  for (const file of readdirSync(directory)
    .filter((entry) => entry.endsWith('.json'))
    .sort()) {
    const path = join(directory, file)
    let record: ReviewRecord | null = null
    try {
      record = parse(readFileSync(path, 'utf8')) as ReviewRecord
    } catch {
      // note: A record half written when its process died is as stale as one whose process is gone.
    }
    if (record !== null && isAlive(record.pid)) running.push(record)
    else rmSync(path, { force: true })
  }
  return running
}

/**
 * Record a review as running.
 *
 * @param directory - Where the records are kept
 * @param record - What the starting review recorded about itself
 * @param isAlive - Whether a process is running
 * @throws {Error} When a running review has the name, or listens on one of the ports
 */
export function recordReview(directory: string, record: ReviewRecord, isAlive: IsAlive = processAlive): void {
  const running = runningReviews(directory, isAlive)
  const named = running.find((other) => other.name === record.name)
  if (named !== undefined) throw createError(`A review named ${record.name} is running at ${named.url} (process ${named.pid}).`)
  const holder = running.find((other) => other.ports.some((port) => record.ports.includes(port)))
  if (holder !== undefined) {
    throw createError(
      `The review ${holder.name} (process ${holder.pid}) listens on ${holder.ports.join(', ')}; choose ports clear of them.`
    )
  }
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, `${reviewName(record.name)}.json`), `${stringify(record, null, 2)}\n`)
}

/**
 * Remove a review's record, when it is still the record of that process.
 *
 * @param directory - Where the records are kept
 * @param name - The name the review is listed by
 * @param pid - The process that recorded it
 */
export function releaseReview(directory: string, name: string, pid: number): void {
  const path = join(directory, `${reviewName(name)}.json`)
  if (!existsSync(path)) return
  try {
    if ((parse(readFileSync(path, 'utf8')) as ReviewRecord).pid !== pid) return
  } catch {
    // note: An unreadable record belongs to no running review.
  }
  rmSync(path, { force: true })
}

/**
 * Take the turn to build, which one review holds at a time: `next build` shares the checkout's `.next/` and gives up at once when
 * another build holds it, so reviews take turns instead. A turn whose holder is gone is taken over.
 *
 * @param path - The file that holds the turn
 * @param pid - The process taking it
 * @param isAlive - Whether a process is running
 * @returns Null once the turn is this process's, or the process that holds it
 */
export function takeBuildTurn(path: string, pid: number, isAlive: IsAlive = processAlive): number | null {
  try {
    writeFileSync(path, String(pid), { flag: 'wx' })
    return null
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const holder = parseInt(readFileSync(path, 'utf8'), 10)
  if (holder === pid) return null
  if (isNaN(holder) || !isAlive(holder)) {
    rmSync(path, { force: true })
    return takeBuildTurn(path, pid, isAlive)
  }
  return holder
}

/**
 * Give up the turn to build, when this process holds it.
 *
 * @param path - The file that holds the turn
 * @param pid - The process giving it up
 */
export function endBuildTurn(path: string, pid: number): void {
  if (existsSync(path) && parseInt(readFileSync(path, 'utf8'), 10) === pid) rmSync(path, { force: true })
}
