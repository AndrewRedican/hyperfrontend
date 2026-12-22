/**
 * The checks on a run's commit that are no job of the run, as the closing job reports them: all of
 * them come to one phase, or to none while what they ended as is not known. On a change run the
 * list is read again while a check still runs, since the checks of a commit end minutes apart. The
 * list is a host adapter's to read; nothing here names a host.
 *
 * @module run-state/other-checks
 */

import type { EndedPhaseReport } from '@hyperfrontend/forge/runs'

/** A check on a commit that is no job of the run that reads it. */
export interface OtherCheck {
  /** What the host calls it. */
  readonly name: string
  /** Who reported it, for a reader: an application's name, or the kind of thing it is. */
  readonly from: string
  /** How far it is. */
  readonly state: 'running' | 'ended'
  /** What it ended as. Null while it runs. */
  readonly outcome: 'success' | 'failure' | 'cancelled' | null
  /** The address of its page. Null where the host has none. */
  readonly url: string | null
  /** Whether the closing job waits for it while it runs: false for a mark that may stay open for days, such as an agreement nobody has signed. */
  readonly awaited: boolean
}

/** How long the closing job pauses between two reads of the list, in milliseconds. */
export const OTHER_CHECKS_INTERVAL_MS = 20_000

/** How long the closing job reads the list again at most, in milliseconds. */
export const OTHER_CHECKS_LIMIT_MS = 600_000

/** What the list comes to. */
export interface OtherChecksReport {
  /** The phase to send, or null where there is none to state. */
  readonly phase: EndedPhaseReport | null
  /** The lines the job prints: one for each check that failed, one for each still running, and what they come to. */
  readonly lines: readonly string[]
}

/** What the phase is made with. */
export interface PhaseOptions {
  /** The phase's name. */
  readonly phase: string
  /** When the list was read, which is when the phase ended. */
  readonly readAt: number
  /** What the address of a page the service takes starts with: the page of the one check that failed is the phase's own only below it. */
  readonly runPages: string
}

/** How the list is read. */
export interface ReadOptions {
  /** Reads the list from the host. It rejects where the host does not answer. */
  readonly read: () => Promise<readonly OtherCheck[]>
  /** Whether a check still running is waited for. */
  readonly wait: boolean
  /** How long between two reads, in milliseconds. */
  readonly intervalMs: number
  /** How long the reads go on at most, in milliseconds. */
  readonly limitMs: number
  /** The clock. */
  readonly now: () => number
  /** Pauses, no longer than until the signal aborts. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>
  /** Ends the wait when aborted: a job told to stop still ends its attempt, with what was last read. */
  readonly signal: AbortSignal
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
}

/** What the closing job reads and reports the other checks with. */
export interface ClosingChecksOptions extends ReadOptions, Omit<PhaseOptions, 'readAt'> {
  /** Writes a notice. */
  readonly notice: (message: string) => void
}

/**
 * A check as a line names it.
 *
 * @param check - Any check of the list
 * @returns Its name, and who reported it
 */
function labelOf(check: OtherCheck): string {
  return `${check.name} (${check.from})`
}

/**
 * The checks the closing job waits for.
 *
 * @param checks - The list as read
 * @returns Those still running that end by themselves
 */
function heldOf(checks: readonly OtherCheck[]): readonly OtherCheck[] {
  return checks.filter((check) => check.state === 'running' && check.awaited)
}

/**
 * The page the phase links: that of the check that failed, where one alone did and its page is one the
 * service takes. The service refuses a phase whose page lies anywhere else, and a refused phase is a
 * failure nobody is shown.
 *
 * @param failed - The checks that failed
 * @param runPages - What the address of a page the service takes starts with
 * @returns The page, or null
 */
function pageOf(failed: readonly OtherCheck[], runPages: string): string | null {
  if (failed.length !== 1) return null
  const { url } = failed[0] as OtherCheck
  return url !== null && url.startsWith(runPages) ? url : null
}

/**
 * The phase the other checks come to, and the lines that say why: a failure where any failed, whatever
 * else still runs; nothing while one still runs, since what is not known is not stated; else a
 * cancellation where one was cancelled; else a success. No check at all is no phase.
 *
 * @param checks - The list as read
 * @param options - The phase's name, when the list was read, and where a page the service takes lies
 * @returns The phase or null, and the lines
 */
export function otherChecksReport(checks: readonly OtherCheck[], options: PhaseOptions): OtherChecksReport {
  const failed = checks.filter((check) => check.outcome === 'failure')
  const running = checks.filter((check) => check.state === 'running')
  const outcome =
    failed.length > 0
      ? 'failure'
      : running.length > 0 || checks.length === 0
        ? null
        : checks.some((check) => check.outcome === 'cancelled')
          ? 'cancelled'
          : 'success'
  const paged = (what: string, check: OtherCheck): string =>
    `other check ${what}: ${labelOf(check)}${check.url === null ? '' : ` ${check.url}`}`
  const counted = `other checks: ${checks.length} on the commit, ${failed.length} failed, ${running.length} still running`
  const lines = [
    ...failed.map((check) => paged('failed', check)),
    ...running.map((check) => paged('still running', check)),
    outcome === null ? `${counted}; no phase is reported` : `${counted}; the phase ${options.phase} ended ${outcome}`,
  ]
  if (outcome === null) return { phase: null, lines }
  const url = pageOf(failed, options.runPages)
  return { phase: { schema: 1, phase: options.phase, state: 'ended', outcome, startedAt: null, endedAt: options.readAt, url }, lines }
}

/**
 * Reads the list, and where it is waited for, again after each pause while a check that ends by itself
 * still runs: until two reads in a row find none, the second there for a check filed just after the
 * run it reports on ended, until the limit, or until the signal aborts. A later read that fails counts
 * as one that found a check running.
 *
 * @param options - The reader, whether to wait, the pause, the limit, the clock, the signal and where lines go
 * @returns The list as last read
 * @throws {Error} What the first read rejected with
 */
export async function settledChecks(options: ReadOptions): Promise<readonly OtherCheck[]> {
  const { read, intervalMs, now, sleep, signal } = options
  let checks = await read()
  const held = heldOf(checks)
  if (!options.wait || held.length === 0) return checks
  options.say(`other checks: waiting up to ${options.limitMs / 60_000} min for ${held.map(labelOf).join(', ')}`)
  const deadline = now() + options.limitMs
  let quiet = false
  while (now() + intervalMs <= deadline) {
    await sleep(intervalMs, signal)
    if (signal.aborted) return checks
    try {
      checks = await read()
      const settled = heldOf(checks).length === 0
      if (settled && quiet) return checks
      quiet = settled
    } catch {
      // why: the host failing one read of many says nothing of the checks, and the next read asks again
      quiet = false
    }
  }
  return checks
}

/**
 * What the closing job does about the other checks: reads them, waits where it is told to, prints
 * what it found and answers the phase to send. A list the host does not hand over is a notice and no
 * phase, never a failed job.
 *
 * @param options - The reader, the wait, the phase's name, where a page the service takes lies, and where lines and notices go
 * @returns The phase, or null where there is none to state
 */
export async function otherChecksPhase(options: ClosingChecksOptions): Promise<EndedPhaseReport | null> {
  try {
    const checks = await settledChecks(options)
    const { phase, lines } = otherChecksReport(checks, { phase: options.phase, runPages: options.runPages, readAt: options.now() })
    for (const line of lines) options.say(line)
    return phase
  } catch (error) {
    options.notice(`the commit's other checks could not be read: ${error instanceof Error ? error.message : String(error)}`)
    return null
  }
}
