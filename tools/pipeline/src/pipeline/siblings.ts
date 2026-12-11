/**
 * Waits for the job of a sibling leg of the same run to end, by polling the CI host's list of the
 * run's jobs: the Linux environment waits for the Windows and macOS ones before it publishes. The
 * run state's word on the same leg is asked for beside the host's, and logged or also obeyed.
 *
 * @module pipeline/siblings
 */

import type { HostJob } from '@hyperfrontend/forge'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { PipelineRule } from './model'

/** Lists the jobs of the run, as the CI host knows them. */
export type FetchJobs = () => Promise<readonly HostJob[]>

/** The outcomes of a wait beyond the job's own outcome. */
export const WaitOutcome = freeze({
  /** The job had not ended within the time limit. */
  Timeout: 'timeout',
  /** The run has no job of that leg. */
  Absent: 'absent',
  /** The run was interrupted while it waited. */
  Interrupted: 'interrupted',
} as const)

/** How a wait runs. */
export interface WaitOptions {
  /** Lists the jobs. */
  readonly fetchJobs: FetchJobs
  /** The leg whose job is waited for. */
  readonly name: string
  /** How long to wait at most, in milliseconds. */
  readonly timeoutMs: number
  /** How long between two polls, in milliseconds. */
  readonly intervalMs: number
  /** Pauses, no longer than until the signal aborts; a timer unless a test supplies another. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  /** The clock. */
  readonly now?: () => number
  /** Ends the wait when aborted. */
  readonly signal?: AbortSignal
}

/**
 * Pauses for a while, or until a signal aborts.
 *
 * @param ms - How long, in milliseconds
 * @param signal - Ends the pause early when aborted
 * @returns Resolves after the pause, or as the signal aborts, at once when it already has
 */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return createPromise((resolve) => {
    if (signal?.aborted === true) {
      resolve()
      return
    }
    const wake = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', wake)
      resolve()
    }
    const timer = setTimeout(wake, ms)
    signal?.addEventListener('abort', wake, { once: true })
  })
}

/**
 * Waits until the job of a leg ends. A poll that fails counts as an unfinished job, so the wait
 * polls again until the deadline. An aborted signal ends the wait before the next poll.
 *
 * @param options - The lister, the leg, the limits, the clock and the signal
 * @returns The job's outcome, `timeout`, `absent` or `interrupted`
 * @throws {Error} The last poll's error, when that poll failed at or past the deadline
 */
export async function waitForJob(options: WaitOptions): Promise<string> {
  const now = options.now ?? dateNow
  const sleep = options.sleep ?? pause
  const deadline = now() + options.timeoutMs
  for (;;) {
    if (options.signal?.aborted === true) return WaitOutcome.Interrupted
    try {
      const job = (await options.fetchJobs()).find((item) => item.leg === options.name)
      if (job === undefined) return WaitOutcome.Absent
      if (job.state === 'ended') return job.outcome ?? 'failure'
      if (now() >= deadline) return WaitOutcome.Timeout
    } catch (error) {
      if (now() >= deadline) throw error
    }
    await sleep(options.intervalMs, options.signal)
  }
}

/** Who decides whether the publishes may run: the CI host alone, with the run state's word logged beside it, or both. */
export type GateAuthority = 'host' | 'host-and-service'

/** How the publish gate waits for the sibling job. */
export interface GateOptions extends Omit<WaitOptions, 'fetchJobs' | 'name'> {
  /** The leg the publishes wait for. */
  readonly name: string
  /** Lists the jobs, or null when the CI host cannot be asked. */
  readonly fetchJobs: FetchJobs | null
  /** The run state's word on how a leg ended, null while it has not; absent or null where the service cannot be asked. */
  readonly askService?: ((leg: string) => Promise<string | null>) | null
  /** Who decides: the host alone unless set. */
  readonly decides?: GateAuthority
  /** Receives the line that sets the two words side by side. */
  readonly report?: (line: string) => void
}

/** One side's word on the sibling leg. */
interface Word {
  /** The leg's outcome, or why there is none. */
  readonly said: string
  /** Why the publishes must not run on this word, or null when they may. */
  readonly closed: string | null
}

/**
 * Text of whatever a call rejected with.
 *
 * @param error - The rejection
 * @returns Its message
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The CI host's word on the sibling leg, after its job ended, timed out or could not be asked about.
 *
 * @param options - The leg, the lister, the limits and the clock
 * @returns What the host said of the leg, and whether the publishes must wait on it
 */
async function hostWord(options: GateOptions): Promise<Word> {
  const { name, fetchJobs } = options
  if (fetchJobs === null)
    return { said: 'nothing', closed: `${PipelineRule.SiblingEnvironment}: the CI host cannot be asked about ${name}` }
  try {
    const outcome = await waitForJob({ ...options, name, fetchJobs })
    if (outcome === WaitOutcome.Interrupted)
      return {
        said: 'nothing before the run was interrupted',
        closed: `${PipelineRule.Cancelled}: the run was interrupted while waiting on ${name}`,
      }
    return { said: outcome, closed: outcome === 'success' ? null : `${PipelineRule.SiblingEnvironment}: ${name} concluded ${outcome}` }
  } catch (error) {
    return { said: 'nothing', closed: `${PipelineRule.SiblingEnvironment}: asking about ${name} failed: ${messageOf(error)}` }
  }
}

/**
 * The run state's word on the sibling leg: asked once when the host decides, so a service that is down never holds the publishes;
 * polled to the deadline when it decides too.
 *
 * @param options - The leg, the service's reader, who decides, the limits and the clock
 * @returns What the run state said of the leg, and whether the publishes must wait on it
 */
async function serviceWord(options: GateOptions): Promise<Word> {
  const { name, askService = null } = options
  const rule = PipelineRule.SiblingEnvironment
  if (askService === null) return { said: 'nothing: it cannot be asked', closed: `${rule}: the run state cannot be asked about ${name}` }
  const ask = (): Promise<string | null> => askService(name)
  try {
    const outcome = options.decides === 'host-and-service' ? await pollService(options, ask) : await ask()
    if (outcome === null) return { said: 'nothing yet', closed: `${rule}: the run state holds no end of ${name}` }
    return { said: outcome, closed: outcome === 'success' ? null : `${rule}: the run state says ${name} ended ${outcome}` }
  } catch (error) {
    return { said: `nothing: ${messageOf(error)}`, closed: `${rule}: asking the run state about ${name} failed: ${messageOf(error)}` }
  }
}

/**
 * Polls the run state until it holds the leg's end, the deadline passes or the signal aborts. A poll that fails counts as no end yet
 * until the deadline.
 *
 * @param options - The limits, the clock and the signal
 * @param ask - One question
 * @returns The outcome, or null at the deadline or once the signal aborted
 * @throws {Error} The last poll's error, when that poll failed at or past the deadline
 */
async function pollService(options: GateOptions, ask: () => Promise<string | null>): Promise<string | null> {
  const now = options.now ?? dateNow
  const sleep = options.sleep ?? pause
  const deadline = now() + options.timeoutMs
  for (;;) {
    try {
      const outcome = await ask()
      if (outcome !== null || now() >= deadline || options.signal?.aborted === true) return outcome
    } catch (error) {
      if (now() >= deadline || options.signal?.aborted === true) throw error
    }
    await sleep(options.intervalMs, options.signal)
  }
}

/**
 * The gate the publishes wait at: the sibling leg's outcome, asked for once however many
 * publishes wait. The CI host decides unless told otherwise: the gate closes when the job did not
 * succeed, did not end in time, or could not be asked about, and when the run is interrupted while
 * it waits; the run state's word is logged beside it. When both decide, the run state must also
 * say the leg ended with success.
 *
 * @param options - The leg, the lister, the service's reader, who decides, the limits, the clock and the signal
 * @returns A function answering why the publishes must not run, or null when they may; it never rejects
 */
export function siblingGate(options: GateOptions): () => Promise<string | null> {
  let pending: Promise<string | null> | null = null
  const decide = async (): Promise<string | null> => {
    const host = await hostWord(options)
    const service = await serviceWord(options)
    options.report?.(`the publishes wait on ${options.name}: the CI host says ${host.said}, the run state says ${service.said}`)
    return options.decides === 'host-and-service' ? (host.closed ?? service.closed) : host.closed
  }
  return async () => {
    pending ??= decide()
    return pending
  }
}
