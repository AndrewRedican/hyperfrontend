import type { ResolvedRetryPolicy } from '../service/retry'
import type { JsonValue } from '../service/run-contract'
import type { EnqueueOptions, JobQueueOptions, LeasedJob, LeaseOptions } from './contract'
import type { ArgumentProblem } from './rules'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isIntegerBetween } from '../service/option-checks'
import { resolveRetryPolicy, retryDelayMs, retryPolicyProblems } from '../service/retry'
import {
  delayProblem,
  firstProblem,
  integerOptionProblem,
  leaseProblem,
  sequenceProblem,
  tenantProblem,
  unknownMemberProblem,
} from './rules'

/** What a queue holds of a job at the moment it hands it out. */
export interface LeasedJobFields {
  /** The tenant the job was enqueued for. */
  readonly tenant: string
  /** The queue the job was taken from. */
  readonly queue: string
  /** The job's id within its tenant. */
  readonly id: string
  /** The payload's JSON text, as it was kept. */
  readonly payloadText: string
  /** When the job was enqueued. */
  readonly createdAt: number
  /** How many attempts are spent, this one included. */
  readonly attempt: number
  /** How many attempts the job has in all. */
  readonly maxAttempts: number
  /** Which hand-out of the job this is. */
  readonly delivery: number
  /** When the lease runs out. */
  readonly leaseUntil: number
}

/** The lease options with the limit present. */
export interface ResolvedLeaseOptions {
  /** How long the worker has before the job is handed to another. */
  readonly leaseMs: number
  /** The most jobs to take. */
  readonly limit: number
}

// note: The one code of an option or a job outside its rule.
const INVALID = 'store-argument-invalid'

// note: The members the options of an `enqueue` and of a `lease` may hold.
const ENQUEUE_OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['delayMs', 'retry'])
const LEASE_OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['leaseMs', 'limit'])

// note: The policy of a job enqueued into a queue that names none.
const DEFAULT_POLICY = /*#__PURE__*/ freeze({ attempts: 5 })

/**
 * Tells whether a value is an object with members to read.
 *
 * @param value - The value offered.
 * @returns `true` for an object that is neither `null` nor an array.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Lists what is wrong with the options every job queue takes, for the one error of a factory's construction check.
 *
 * @param given - The options a queue was built with, as given, which no compiler need have seen.
 * @returns One entry for `maxPayloadBytes`, then one line per problem of `retry`, each prefixed with the option's name; a `null` is an option inside its rule.
 *
 * @example The lines of a queue built with a policy that never runs
 * ```typescript
 * queueOptionProblems({ retry: { attempts: 0 } })
 * // [null, 'retry: "attempts" must be an integer between 1 and 100.']
 * ```
 */
export function queueOptionProblems(given: Readonly<Record<string, unknown>>): readonly (string | null)[] {
  return [
    integerOptionProblem('maxPayloadBytes', given['maxPayloadBytes'], 1, 1048576),
    ...(given['retry'] === undefined ? [] : retryPolicyProblems(given['retry']).map((problem) => `retry: ${problem}`)),
  ]
}

/**
 * Resolves the policy of a job enqueued without one, from options that passed `queueOptionProblems`.
 *
 * @param options - The options a queue was built with.
 * @returns The queue's policy with every field present, which is five attempts with the default waits when the options name none.
 *
 * @example The policy of a queue built without options
 * ```typescript
 * queuePolicy({}) // { attempts: 5, baseMs: 1000, factor: 2, capMs: 300000, jitter: 0.5 }
 * ```
 */
export function queuePolicy(options: JobQueueOptions): ResolvedRetryPolicy {
  return resolveRetryPolicy(options.retry ?? DEFAULT_POLICY)
}

/**
 * Checks the options of an `enqueue`.
 *
 * @param options - The value offered as options; `undefined` is no option.
 * @returns `store-argument-invalid` for a member that is neither `delayMs` nor `retry`, a delay outside its rule or a retry policy that does not resolve, else `null`.
 *
 * @example A delay below zero, and one under a name no queue knows
 * ```typescript
 * enqueueProblem({ delayMs: 5000, retry: { attempts: 8 } }) // null
 * enqueueProblem({ delayMs: -1 }) // 'store-argument-invalid'
 * enqueueProblem({ delayMS: 5000 }) // 'store-argument-invalid'
 * ```
 */
export function enqueueProblem(options: unknown): ArgumentProblem {
  if (options === undefined) {
    return null
  }
  if (!isRecord(options)) {
    return INVALID
  }
  const { delayMs, retry } = options
  return firstProblem(
    unknownMemberProblem(options, ENQUEUE_OPTIONS),
    delayProblem(delayMs),
    retry === undefined || retryPolicyProblems(retry).length === 0 ? null : INVALID
  )
}

/**
 * Resolves the policy a job is stored with, from options that passed `enqueueProblem`. A policy given to `enqueue` is used whole in place of the queue's.
 *
 * @param options - The options of the `enqueue`, or `undefined`.
 * @param ofQueue - The queue's own policy.
 * @returns The job's policy with every field present.
 *
 * @example A job that brings its own policy
 * ```typescript
 * jobPolicy({ retry: { attempts: 8, baseMs: 5000 } }, queuePolicy({})).attempts // 8
 * jobPolicy(undefined, queuePolicy({})).attempts // 5
 * ```
 */
export function jobPolicy(options: EnqueueOptions | undefined, ofQueue: ResolvedRetryPolicy): ResolvedRetryPolicy {
  return options?.retry === undefined ? ofQueue : resolveRetryPolicy(options.retry)
}

/**
 * Checks the options of a `lease`.
 *
 * @param options - The value offered as options.
 * @returns `store-argument-invalid` for a member that is neither `leaseMs` nor `limit`, a `leaseMs` that is no integer from 1 to one day of milliseconds
 * or a `limit` that is no integer from 1 to 100, else `null`.
 *
 * @example A lease without a duration, and one with a limit under a name no queue knows
 * ```typescript
 * leaseOptionsProblem({ leaseMs: 30000 }) // null
 * leaseOptionsProblem({ limit: 10 }) // 'store-argument-invalid'
 * leaseOptionsProblem({ leaseMs: 30000, max: 10 }) // 'store-argument-invalid'
 * ```
 */
export function leaseOptionsProblem(options: unknown): ArgumentProblem {
  if (!isRecord(options)) {
    return INVALID
  }
  const { leaseMs, limit } = options
  return firstProblem(
    unknownMemberProblem(options, LEASE_OPTIONS),
    leaseProblem(leaseMs),
    limit === undefined || isIntegerBetween(limit, 1, 100) ? null : INVALID
  )
}

/**
 * Reads lease options that passed `leaseOptionsProblem` into a form with the limit present.
 *
 * @param options - What a worker asked of the `lease`.
 * @returns The duration and the limit, which is 1 when the worker named none.
 *
 * @example A worker that takes one job at a time
 * ```typescript
 * resolveLeaseOptions({ leaseMs: 30000 }) // { leaseMs: 30000, limit: 1 }
 * ```
 */
export function resolveLeaseOptions(options: LeaseOptions): ResolvedLeaseOptions {
  return { leaseMs: options.leaseMs, limit: options.limit ?? 1 }
}

/**
 * Checks a job a worker hands back to `complete` or `retry`. Only the three members a queue reads are judged: the tenant, the id and the delivery.
 *
 * @param job - The value offered as a job.
 * @returns `store-argument-invalid` unless the tenant follows the tenant rule, the id is the decimal text of a positive integer of at most 15 digits and the delivery is a positive safe integer.
 *
 * @example A value that is no job
 * ```typescript
 * jobProblem({ tenant: 'acme', id: '12', delivery: 1 }) // null
 * jobProblem({ tenant: 'acme', id: '12', delivery: 0 }) // 'store-argument-invalid'
 * ```
 */
export function jobProblem(job: unknown): ArgumentProblem {
  if (!isRecord(job)) {
    return INVALID
  }
  return firstProblem(
    tenantProblem(job['tenant']),
    sequenceProblem(job['id']),
    isIntegerBetween(job['delivery'], 1, MAX_SAFE_INTEGER) ? null : INVALID
  )
}

/**
 * Builds one hand-out of a job as a worker receives it, with a payload parsed afresh from the text a queue keeps.
 *
 * @param fields - What the queue holds of the job at this lease.
 * @returns The leased job, frozen; its payload is a copy nothing else holds.
 * @throws {SyntaxError} When the text is no JSON, which a queue that stored the text itself never meets.
 *
 * @example The first hand-out of a job
 * ```typescript
 * leasedJob({
 *   tenant: 'acme',
 *   queue: 'webhooks',
 *   id: '1',
 *   payloadText: '{"hook":"deploy"}',
 *   createdAt: 1700000000000,
 *   attempt: 1,
 *   maxAttempts: 5,
 *   delivery: 1,
 *   leaseUntil: 1700000030000,
 * }).payload // { hook: 'deploy' }
 * ```
 */
export function leasedJob(fields: LeasedJobFields): LeasedJob {
  const { payloadText, ...rest } = fields
  return freeze({ ...rest, payload: parse(payloadText) as JsonValue })
}

/**
 * Decides what a `retry` does with a job its delivery still holds, from the attempt count the queue keeps for it:
 * never from the `attempt` of the value a worker passed, which a worker may have changed or copied from an older hand-out.
 *
 * @param policy - The policy the job was stored with.
 * @param attempts - How many attempts the queue has counted for the job.
 * @param random - A number from 0 up to 1, for the jitter of the wait.
 * @returns The wait before the job is due again, in whole milliseconds, or `null` when the attempt that failed was its last and the job is dead.
 *
 * @example The second failure of a job with five attempts
 * ```typescript
 * backoffMs(queuePolicy({}), 2, () => 0) // 2000
 * backoffMs(queuePolicy({}), 5, () => 0) // null
 * ```
 */
export function backoffMs(policy: ResolvedRetryPolicy, attempts: number, random: () => number): number | null {
  return attempts >= policy.attempts ? null : retryDelayMs(policy, attempts, random)
}
