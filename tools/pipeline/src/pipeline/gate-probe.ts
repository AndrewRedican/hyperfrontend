/**
 * Asks the CI host, once a run's legs have ended, for everything the publish gate of a run on
 * main reads: how each leg's job ended and the results it left, judged chain by chain. The gate
 * itself only runs where something publishes, so a change to it, or to what the host answers,
 * would otherwise be met for the first time after a merge. The probe runs the same reads on every
 * run, and finds a fault wherever the host's word and the results disagree: a leg the host names
 * no end of, a leg that succeeded whose results cannot be read, or whose results leave a chain
 * unproven.
 *
 * @module pipeline/gate-probe
 */

import type { Plan } from './model'
import type { FetchJobs, ReadLegResults, WaitOptions } from './siblings'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { chainProof } from './chain-proof'
import { resultsOf, waitForJob, WaitOutcome } from './siblings'

/** A project whose chain on a leg the results do not prove. */
export interface HeldChain {
  /** The project. */
  readonly project: string
  /** What its chain fell short by. */
  readonly why: string
}

/** What the probe read of one leg. */
export interface LegProbe {
  /** The leg. */
  readonly leg: string
  /** What the CI host said of the leg's job: how it ended, or why it names no end. */
  readonly job: string
  /** Whether the host named an end of the job: only then are the results it left asked for. */
  readonly ended: boolean
  /** Why the results the job left were not read, or null when they were. */
  readonly unread: string | null
  /** How many projects the plan gives a chain on the leg. */
  readonly projects: number
  /** The projects whose chain the results do not prove: every one when the results were not read. */
  readonly held: readonly HeldChain[]
}

/** What the probe found. */
export interface GateProbe {
  /** Each leg the plan gives chains, in the plan's order. */
  readonly legs: readonly LegProbe[]
  /** Where the host's word and the results disagree, or the host names no end of a leg: none when the gate's reads are sound. */
  readonly faults: readonly string[]
}

/** What the probe reads through, with the limits the gate waits by. */
export interface ProbeOptions extends Pick<WaitOptions, 'timeoutMs' | 'intervalMs' | 'sleep' | 'now'> {
  /** The plan the run executed. */
  readonly plan: Pick<Plan, 'chains' | 'environments' | 'tested'>
  /** Lists the jobs of the run. */
  readonly fetchJobs: FetchJobs
  /** Reads the results the job of a leg left. */
  readonly readResults: ReadLegResults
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
 * What the CI host says of a leg's job, asked the way the gate asks.
 *
 * @param options - The lister and the limits
 * @param leg - Whose job is asked about
 * @returns The host's word, and whether it names an end of the job
 */
async function jobOf(options: ProbeOptions, leg: string): Promise<Pick<LegProbe, 'job' | 'ended'>> {
  try {
    const job = await waitForJob({ ...options, name: leg })
    return { job, ended: job !== WaitOutcome.Timeout && job !== WaitOutcome.Absent }
  } catch (error) {
    return { job: `not told: ${messageOf(error)}`, ended: false }
  }
}

/**
 * Reads one leg the way the gate reads it: the job's end first, then the results it left.
 *
 * @param options - The plan, the lister, the reader and the limits
 * @param leg - Which leg is read
 * @returns What was read of the leg
 */
async function probeLeg(options: ProbeOptions, leg: string): Promise<LegProbe> {
  const { plan } = options
  const projects = [...createSet(plan.chains.filter((chain) => chain.environment === leg).map((chain) => chain.project))]
  const word = await jobOf(options, leg)
  const unproven = (unread: string): LegProbe => {
    return { leg, ...word, unread, projects: projects.length, held: projects.map((project) => ({ project, why: unread })) }
  }
  if (!word.ended) return unproven('the CI host named no end of the job')
  try {
    const results = await resultsOf({ ...options, name: leg }, options.readResults)
    const held = projects.flatMap((project) => {
      const why = chainProof({ chains: plan.chains, tree: plan.tested?.tree, results, project, leg })
      return why === null ? [] : [{ project, why }]
    })
    return { leg, ...word, unread: null, projects: projects.length, held }
  } catch (error) {
    return unproven(messageOf(error))
  }
}

/**
 * Why a leg's reads are no sound ground for the gate.
 *
 * @param probe - What was read of the leg
 * @returns The fault, or null when the host's word and the results agree, or the leg did not succeed and so proves nothing either way
 */
function faultOf(probe: LegProbe): string | null {
  const [first] = probe.held
  if (!probe.ended)
    return `the CI host names no end of the job of ${probe.leg} (${probe.job}), which the plan gives ${probe.projects} chains`
  if (probe.job !== 'success' || first === undefined) return null
  if (probe.unread !== null) return `the job of ${probe.leg} succeeded, and the results it left could not be read: ${probe.unread}`
  return `the job of ${probe.leg} succeeded, and the results it left do not prove ${probe.held.length} of its ${probe.projects} chains, the first: ${first.why}`
}

/**
 * Probes what the publish gate reads of a run whose legs have ended.
 *
 * @param options - The plan, the lister of the run's jobs, the reader of a leg's results and the limits
 * @returns Each leg as it was read, and the faults; it never rejects
 *
 * @example In the job that runs after every leg
 * ```typescript
 * const probe = await probeGate({ plan, fetchJobs: host.jobs, readResults, timeoutMs: 60_000, intervalMs: 5_000 })
 * if (probe.faults.length > 0) process.exitCode = 1
 * ```
 */
export async function probeGate(options: ProbeOptions): Promise<GateProbe> {
  const legs: LegProbe[] = []
  for (const leg of options.plan.environments) legs.push(await probeLeg(options, leg))
  return { legs, faults: legs.flatMap((probe) => faultOf(probe) ?? []) }
}

/** How many held chains of a leg are named before the rest are counted. */
const NAMED = 10

/**
 * The probe as a reader sees it.
 *
 * @param probe - What the probe found
 * @returns The Markdown lines: a row per leg, the chains each leg leaves unproven, and the faults
 */
export function probeLines(probe: GateProbe): string[] {
  const lines = [
    '### Publish gate',
    '',
    'What a run on main reads before each publish, read the same way here: how the job of each leg ended, and the results it left.',
    '',
    '| leg | job | results | chains proven |',
    '| --- | --- | --- | --- |',
    ...probe.legs.map(({ leg, job, unread, projects, held }) => {
      return `| ${leg} | ${job} | ${unread === null ? 'read' : 'not read'} | ${projects - held.length} of ${projects} |`
    }),
    '',
  ]
  for (const { leg, unread, held } of probe.legs) {
    if (unread !== null) lines.push(`The results of ${leg} were not read: ${unread}.`, '')
    else if (held.length > 0)
      lines.push(
        `The results of ${leg} leave ${held.length} of its chains unproven, so a publish that waits on ${leg} would be held for:`,
        '',
        ...held.slice(0, NAMED).map(({ project, why }) => `- \`${project}\`: ${why}`),
        ...(held.length > NAMED ? [`- and ${held.length - NAMED} more`] : []),
        ''
      )
  }
  if (probe.faults.length === 0)
    return [...lines, 'The reads are sound: every leg that succeeded left results that prove each of its chains.']
  return [...lines, 'The reads are not sound, so a run on main could not rely on them:', '', ...probe.faults.map((fault) => `- ${fault}`)]
}
