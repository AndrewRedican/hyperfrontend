import type { FailureEvent } from '../../service/events'
import type { ResolvedRetryPolicy } from '../../service/retry'
import type { JsonValue } from '../../service/run-contract'
import type { EnqueueOptions, JobQueue, LeasedJob, LeaseOptions, RetryOutcome } from '../contract'
import type { Database } from './database'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { emitEvent, errorName } from '../../service/events'
import { refuse } from '../built-in-support'
import { backoffMs, enqueueProblem, jobPolicy, jobProblem, leasedJob, leaseOptionsProblem, resolveLeaseOptions } from '../jobs-job'
import { jsonText, nameProblem, tenantProblem } from '../rules'
import { kept, nextOfCounter, storedJson } from './database'

/** What the queue is built with, beside the database. */
export interface JobQueueSettings {
  /** The most bytes of a payload's JSON text in UTF-8. */
  readonly maxPayloadBytes: number
  /** The policy of a job enqueued without one. */
  readonly retry: ResolvedRetryPolicy
  /** A number from 0 up to 1, for the jitter of a backoff. */
  readonly random: () => number
  /** Receives one failure event with the code `store-corrupt` for each job a lease found unreadable. Nothing is reported when omitted. */
  readonly report?: (event: FailureEvent) => void
}

/** What the leasing statement returns of one job. */
interface LeasedRow {
  /** The job's place among all that were enqueued, which orders two jobs due at one instant. */
  readonly seq: number
  /** The tenant the job was enqueued for. */
  readonly tenant: string
  /** The job's id within its tenant. */
  readonly id: number
  /** The payload's JSON text. */
  readonly payload: string
  /** The clock's reading when the job was enqueued. */
  readonly created_at: number
  /** How many attempts are spent, this lease included. */
  readonly attempts: number
  /** Which hand-out of the job this is. */
  readonly deliveries: number
  /** How many attempts the job has in all. */
  readonly max_attempts: number
  /** When the job was due. */
  readonly run_at: number
  /** When the lease runs out. */
  readonly lease_until: number
}

/** What one lease took of its queue. */
interface Taken {
  /** The jobs handed to the worker, in the order they were due. Frozen. */
  readonly jobs: readonly LeasedJob[]
  /** One entry per job whose payload could not be read: the name of what reading it threw. */
  readonly unreadable: readonly string[]
}

/** What a retry reads of the job its delivery holds. */
interface HeldRow {
  /** The JSON text of the policy the job was enqueued with. */
  readonly retry: string
  /** How many attempts the queue has counted for the job. */
  readonly attempts: number
}

const INSERT =
  'INSERT INTO jobs (tenant, id, queue, state, run_at, lease_until, attempts, deliveries, max_attempts, retry, payload, created_at, ended_at) ' +
  "VALUES (?1, ?2, ?3, 'ready', ?4, NULL, 0, 0, ?5, ?6, ?7, ?8, NULL)"

// why: the lease was the delay, so a job with an attempt left is due from the moment its lease ran out
const HAND_BACK =
  "UPDATE jobs SET state = 'ready', run_at = lease_until, lease_until = NULL " +
  "WHERE state = 'leased' AND lease_until <= ?1 AND attempts < max_attempts"

const MARK_DEAD =
  "UPDATE jobs SET state = 'dead', ended_at = ?1, lease_until = NULL " +
  "WHERE state = 'leased' AND lease_until <= ?1 AND attempts >= max_attempts"

const LEASE =
  "UPDATE jobs SET state = 'leased', lease_until = ?1, attempts = attempts + 1, deliveries = deliveries + 1 " +
  "WHERE seq IN (SELECT seq FROM jobs WHERE queue = ?2 AND state = 'ready' AND run_at <= ?3 ORDER BY run_at, seq LIMIT ?4) " +
  'RETURNING seq, tenant, id, payload, created_at, attempts, deliveries, max_attempts, run_at, lease_until'

// why: the leasing statement counted an attempt and a delivery for the row before its payload was read, and a job nobody was handed spent neither
const BURY =
  "UPDATE jobs SET state = 'dead', ended_at = ?1, lease_until = NULL, attempts = attempts - 1, deliveries = deliveries - 1 WHERE seq = ?2"

// note: A delivery holds its job while the row is leased with the delivery's number, whether or not the lease has run out.
const HELD = "tenant = ?1 AND id = ?2 AND state = 'leased' AND deliveries = ?3"

const COMPLETE = `DELETE FROM jobs WHERE ${HELD}`

const SELECT_HELD = `SELECT retry, attempts FROM jobs WHERE ${HELD}`

const RETRY = `UPDATE jobs SET state = 'ready', run_at = ?4, lease_until = NULL WHERE ${HELD}`

const END_DEAD = `UPDATE jobs SET state = 'dead', ended_at = ?4, lease_until = NULL WHERE ${HELD}`

/**
 * Builds one hand-out of a job from the row its lease changed.
 *
 * @param queue - The queue the job was taken from.
 * @param row - What the leasing statement returned.
 * @returns The leased job, frozen.
 * @throws {SyntaxError} For a payload whose text does not parse, which the lease that met it answers by ending the job.
 */
function handOut(queue: string, row: LeasedRow): LeasedJob {
  return leasedJob({
    tenant: row.tenant,
    queue,
    id: `${row.id}`,
    payloadText: row.payload,
    createdAt: row.created_at,
    attempt: row.attempts,
    maxAttempts: row.max_attempts,
    delivery: row.deliveries,
    leaseUntil: row.lease_until,
  })
}

/**
 * Hands back every job whose lease ran out while it has an attempt left: it is due again from the moment the lease ran out.
 * A `lease` call and the reaper's turn both run it, each inside its own transaction.
 *
 * @param database - The open database, inside a transaction.
 * @param at - The clock's reading.
 * @returns How many jobs were handed back.
 *
 * @example The hand-back of a reaper's turn
 * ```typescript
 * const released = database.transaction(() => kept(handBackLeases(database, database.now())))
 * ```
 */
export function handBackLeases(database: Database, at: number): number {
  return database.run(HAND_BACK, at)
}

/**
 * Marks dead every job whose lease ran out on its last attempt. Only the reaper's turn runs it, so a job that died without a worker to say so
 * is always counted by a turn, and through it reported.
 *
 * @param database - The open database, inside a transaction.
 * @param at - The clock's reading, which is also when the jobs are recorded to have died.
 * @returns How many jobs were marked dead.
 *
 * @example The first statement of a reaper's turn
 * ```typescript
 * const dead = database.transaction(() => kept(markDeadLeases(database, database.now())))
 * ```
 */
export function markDeadLeases(database: Database, at: number): number {
  return database.run(MARK_DEAD, at)
}

/**
 * Builds the job queue over an open database. A job is delivered at least once: it is counted when it is leased, a lease that runs out makes it due again
 * at that moment while it has an attempt left, and `complete` and `retry` act only for the delivery that still holds it. A lease runs inside one
 * write transaction, so of two processes that lease over one job, one gets it. A dead job's row is kept until the reaper removes it.
 *
 * A lease that meets a job whose stored payload does not parse ends that job in the same transaction: the row is marked dead with no attempt and no delivery
 * counted, the other jobs of the lease are handed out, and one failure event with the code `store-corrupt` is reported for the row, which carries nothing of the job.
 *
 * @param database - The open database.
 * @param settings - The bound of a payload, the queue's own retry policy, the source of jitter and the sink of a job found unreadable.
 * @returns The queue, frozen.
 *
 * @example Enqueueing a job and working it
 * ```typescript
 * const jobs = sqliteJobQueue(database, { maxPayloadBytes: 65536, retry: queuePolicy({}), random: Math.random })
 * await jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })
 * const [job] = await jobs.lease('webhooks', { leaseMs: 30000 })
 * const outcome = (await deliver(job.payload)) ? await jobs.complete(job) : await jobs.retry(job)
 * ```
 */
export function sqliteJobQueue(database: Database, settings: JobQueueSettings): JobQueue {
  const { maxPayloadBytes, retry: ofQueue, random, report } = settings

  return freeze({
    enqueue: async (tenant: string, queue: string, payload: JsonValue, enqueueOptions?: EnqueueOptions) => {
      const reading = jsonText(payload, maxPayloadBytes)
      refuse(tenantProblem(tenant), nameProblem(queue), reading.problem, enqueueProblem(enqueueOptions))
      const policy = jobPolicy(enqueueOptions, ofQueue)
      const createdAt = database.now()
      const runAt = createdAt + (enqueueOptions?.delayMs ?? 0)
      const id = database.transaction(() => {
        const next = nextOfCounter(database, tenant, 'jobs')
        database.run(INSERT, tenant, next, queue, runAt, policy.attempts, stringify(policy), reading.text as string, createdAt)
        return kept(next)
      })
      return freeze({ tenant, queue, id: `${id}`, createdAt, runAt })
    },
    lease: async (queue: string, leaseOptions: LeaseOptions) => {
      refuse(nameProblem(queue), leaseOptionsProblem(leaseOptions))
      const { leaseMs, limit } = resolveLeaseOptions(leaseOptions)
      const at = database.now()
      const taken = database.transaction<Taken>(() => {
        handBackLeases(database, at)
        const rows = database.all<LeasedRow>(LEASE, at + leaseMs, queue, at, limit)
        // why: the engine returns the rows it changed in no promised order
        rows.sort((left, right) => left.run_at - right.run_at || left.seq - right.seq)
        const jobs: LeasedJob[] = []
        const unreadable: string[] = []
        for (const row of rows) {
          try {
            jobs.push(handOut(queue, row))
          } catch (error) {
            // why: one row nobody can read must not stop its queue, so it ends here and the rest of the lease stands
            database.run(BURY, at, row.seq)
            unreadable.push(errorName(error))
          }
        }
        return kept({ jobs: freeze(jobs), unreadable })
      })
      // why: the event is told once the transaction is kept, so a lease that was undone reports nothing
      for (const name of taken.unreadable) {
        emitEvent(report, freeze({ type: 'failure', code: 'store-corrupt', name, method: null, route: null, path: null }))
      }
      return taken.jobs
    },
    complete: async (job: LeasedJob) => {
      refuse(jobProblem(job))
      return database.run(COMPLETE, job.tenant, parseInt(job.id, 10), job.delivery) === 1
    },
    retry: async (job: LeasedJob) => {
      refuse(jobProblem(job))
      const held = [job.tenant, parseInt(job.id, 10), job.delivery] as const
      return database.transaction<RetryOutcome>(() => {
        const row = database.get<HeldRow>(SELECT_HELD, ...held)
        if (row === undefined) {
          return kept('lost')
        }
        // why: the wait is computed from the attempts the queue counted, never from what the caller's copy of the job says
        const wait = backoffMs(storedJson(row.retry) as ResolvedRetryPolicy, row.attempts, random)
        const at = database.now()
        if (wait === null) {
          database.run(END_DEAD, ...held, at)
          return kept('dead')
        }
        database.run(RETRY, ...held, at + wait)
        return kept('retrying')
      })
    },
  })
}
