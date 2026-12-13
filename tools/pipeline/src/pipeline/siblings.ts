/**
 * Waits for the job of a sibling leg of the same run to end, by polling the CI host's list of the
 * run's jobs: the Linux environment waits for the Windows and macOS ones before it publishes. A
 * publish is held to its own project's chain on the sibling leg and to nothing else of the leg:
 * when the leg's job did not succeed, the chain is judged by the results the job left, the record
 * its own run wrote of every task.
 *
 * @module pipeline/siblings
 */

import type { HostJob } from '@hyperfrontend/forge'
import type { Plan, RunResults } from './model'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { chainOn, chainProof } from './chain-proof'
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
 * How an ended job ended.
 *
 * @param job - A job that has ended
 * @returns Its outcome; `failure` for one the host gave none
 */
function outcomeOf(job: HostJob): string {
  return job.outcome ?? 'failure'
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
      if (job.state === 'ended') return outcomeOf(job)
      if (now() >= deadline) return WaitOutcome.Timeout
    } catch (error) {
      if (now() >= deadline) throw error
    }
    await sleep(options.intervalMs, options.signal)
  }
}

/** Reads the results the job of a leg left, once that job has ended; it rejects when the job left none or they cannot be had. */
export type ReadLegResults = (leg: string) => Promise<RunResults>

/** How often the results a leg's job left are asked for before the gate closes on the last failure: a host's list of what a job uploaded can trail the job's end by a moment. */
export const READ_ATTEMPTS = 3

/** How the publish gate waits for the sibling job. */
export interface GateOptions extends Omit<WaitOptions, 'fetchJobs' | 'name'> {
  /** The leg the publishes wait for. */
  readonly name: string
  /** Lists the jobs, or null when the CI host cannot be asked. */
  readonly fetchJobs: FetchJobs | null
  /** Receives each line the gate says: the CI host's word on the leg, once, and what came of each publish. */
  readonly report?: (line: string) => void
  /** The plan the run executes, which says whether a project has a chain on the leg and of which tasks. */
  readonly plan: Pick<Plan, 'chains' | 'tested'>
  /** Reads the results the leg's job left, or null or absent when the CI host cannot hand them. */
  readonly readResults?: ReadLegResults | null
}

/** The CI host's word on the sibling leg. */
interface Word {
  /** The leg's outcome, or why there is none. */
  readonly said: string
  /** Why the publishes must not run on this word, or null when they may. */
  readonly closed: string | null
  /** Whether the leg's job ended, with whatever outcome: only then has it left the results it is going to leave. */
  readonly ended: boolean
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
  const rule = PipelineRule.SiblingEnvironment
  if (fetchJobs === null) return { said: 'nothing', closed: `${rule}: the CI host cannot be asked about ${name}`, ended: false }
  try {
    const outcome = await waitForJob({ ...options, name, fetchJobs })
    if (outcome === WaitOutcome.Interrupted)
      return {
        said: 'nothing before the run was interrupted',
        closed: `${PipelineRule.Cancelled}: the run was interrupted while waiting on ${name}`,
        ended: false,
      }
    const ended = outcome !== WaitOutcome.Timeout && outcome !== WaitOutcome.Absent
    return { said: outcome, closed: outcome === 'success' ? null : `${rule}: ${name} concluded ${outcome}`, ended }
  } catch (error) {
    return { said: 'nothing', closed: `${rule}: asking about ${name} failed: ${messageOf(error)}`, ended: false }
  }
}

/** What reading the results a leg's job left is told. */
export type ReadOptions = Pick<GateOptions, 'name' | 'intervalMs' | 'sleep' | 'signal'>

/**
 * The results a leg's job left, asked for again after a read that failed, a pause between two tries.
 *
 * @param options - The leg, the pause and the signal
 * @param read - The reader
 * @returns What the first read that succeeded answered
 * @throws {Error} What the last try rejected with
 */
export async function resultsOf(options: ReadOptions, read: ReadLegResults): Promise<RunResults> {
  const sleep = options.sleep ?? pause
  let attempt = 0
  for (;;) {
    attempt += 1
    try {
      return await read(options.name)
    } catch (error) {
      if (attempt >= READ_ATTEMPTS || options.signal?.aborted === true) throw error
    }
    await sleep(options.intervalMs, options.signal)
  }
}

/**
 * The gate the publishes wait at. A publish is held to its own project's chain on the sibling leg
 * and to nothing else of the leg. The leg's job is waited for once, however many publishes ask.
 * When it ended with success, every chain of it succeeded and the gate opens. When it ended any
 * other way, the results the job left are read once and each publish is judged by them: the gate
 * opens for a project whose every planned task on the leg is in them as a success, and closes for
 * any other naming the task that fell short, so one chain failing, or the job stopping part-way,
 * holds back only the publishes it leaves unproven. Results that cannot be read prove nothing, and
 * neither does a job that did not end in time or could not be asked about, nor a run interrupted
 * while the gate waits: the gate then closes for every project with a chain on the leg. A project
 * the plan gives no chain on the leg has nothing there to wait for.
 *
 * @param options - The leg, the lister, the plan, the reader of the leg's results, the limits, the clock and the signal
 * @returns A function answering why a project's publish must not run, or null when it may; it never rejects
 */
export function siblingGate(options: GateOptions): (project: string) => Promise<string | null> {
  const { name, plan, readResults = null } = options
  const rule = PipelineRule.SiblingEnvironment
  let ending: Promise<Word> | null = null
  let reading: Promise<RunResults> | null = null
  const ended = (): Promise<Word> => {
    ending ??= hostWord(options).then((host) => {
      const judged = host.ended && host.closed !== null ? ', so each publish is judged by its own chain in the results the job left' : ''
      options.report?.(`the publishes wait on ${name}: the CI host says ${host.said}${judged}`)
      return host
    })
    return ending
  }
  const chainWord = async (chains: Pick<Plan, 'chains' | 'tested'>, project: string): Promise<string | null> => {
    const host = await ended()
    if (host.closed === null || !host.ended) return host.closed
    if (readResults === null) return `${host.closed}, and the CI host cannot hand the results it left`
    reading ??= resultsOf(options, readResults)
    try {
      const short = chainProof({ chains: chains.chains, tree: chains.tested?.tree, results: await reading, project, leg: name })
      return short === null ? null : `${rule}: ${short}`
    } catch (error) {
      return `${host.closed}, and the results it left could not be read: ${messageOf(error)}`
    }
  }
  return async (project) => {
    if (chainOn(plan.chains, project, name) === undefined) return null
    const closed = await chainWord(plan, project)
    options.report?.(`the publish of ${project} waited on its chain on ${name}: ${closed ?? 'it may run'}`)
    return closed
  }
}
