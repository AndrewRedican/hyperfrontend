import type { RetryPolicy, ScheduleOptions, TurnContext } from '@hyperfrontend/server'
import type { LeasedJob } from '@hyperfrontend/server/store'
import type { HeldSecret } from '../environment'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAllSettled } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { AUDIT } from '../audit'
import { whileHeld } from '../instance'
import { signPushEvent } from '../pushes/event'
import { hookUrlProblem } from './url'

/** A webhook job's payload, as the push recorder enqueues it: one event for one hook. */
interface HookJob {
  /** The hook's id. */
  readonly hook: string
  /** The repository's id. */
  readonly repository: string
  /** The repository's path when the event was written. */
  readonly path: string
  /** The delivery's id, the same on every attempt. */
  readonly delivery: string
  /** `push` or `tag`. */
  readonly event: string
  /** The event's JSON text, sent unchanged on every attempt. */
  readonly body: string
}

/** The name of the schedule that delivers webhooks. */
export const HOOK_SCHEDULE = 'webhooks'

/** How often the worker looks for due deliveries, in milliseconds. */
export const HOOK_EVERY_MS = 1000

/** The longest one turn of the worker may take, in milliseconds: twice the longest attempt. */
export const HOOK_TURN_MS = 20000

/** How long a delivery is leased to the worker, in milliseconds, after which another turn may take it. */
export const HOOK_LEASE_MS = 30000

/** The most deliveries one turn takes, all sent at once. */
export const HOOK_JOBS_A_TURN = 4

/** The longest one attempt waits for the receiver's answer, in milliseconds. */
export const HOOK_TIMEOUT_MS = 10000

/** The `User-Agent` of every delivery: the software and its contract, never the instance's operator. */
export const HOOK_USER_AGENT = 'forge-webhooks/1'

/**
 * Builds the policy a webhook job is enqueued under, which the queue keeps for the life of the job: eight attempts, the wait doubling
 * from the base up to an hour, a fifth of each wait left to chance. With the default base of 30 s that is eight attempts over about an
 * hour.
 *
 * @param baseMs - The wait after the first failed attempt, in milliseconds: the instance's `FORGE_HOOK_RETRY_BASE`.
 * @returns The policy, frozen.
 *
 * @example The policy at the default base
 * ```typescript
 * hookRetryPolicy(30000) // { attempts: 8, baseMs: 30000, factor: 2, capMs: 3600000, jitter: 0.2 }
 * ```
 */
export function hookRetryPolicy(baseMs: number): RetryPolicy {
  return freeze({ attempts: 8, baseMs, factor: 2, capMs: 3600000, jitter: 0.2 })
}

/**
 * Builds the schedule that delivers webhooks. Each turn leases up to four due jobs and posts them at once: the event's body as it was
 * written, signed under the hook's secret and, while that secret is being rotated, under its previous value too. A 2xx answer completes a
 * job; any other answer, a redirect included, a failure of the network and ten seconds without an answer give it back to be tried again by
 * its policy, and its last failed attempt is audited as `hook.dead` and reported. A job whose repository or hook is gone, whose secret the
 * settings no longer name, or whose URL the settings no longer allow, is completed without a delivery. Nothing of a body, an answer or a
 * secret is reported or recorded.
 *
 * @param runtime - The running instance: its settings, its held secrets, its stores, its clock and the HTTP function of its options.
 * @param registry - The registry whose hooks, repositories and queues the worker reads.
 * @returns The schedule's options, whose turn runs only while the instance holds its lease.
 *
 * @example Starting the worker beside a service
 * ```typescript
 * const deliveries = startSchedule(webhookSchedule(runtime, registry), { report: runtime.report, signal: runtime.signal, now: runtime.now })
 * ```
 */
export function webhookSchedule(runtime: ForgeRuntime, registry: Registry): ScheduleOptions {
  const { tenant, settings, clock, git } = runtime
  const { collections } = registry
  const queue = runtime.stores.jobs
  const send = runtime.options.fetch ?? ((url: string, init: RequestInit) => fetch(url, init))
  // why: the environment declares every variable the settings name, so each reads as a held secret or as null, never as nothing at all
  const held = runtime.values.held as Readonly<Record<string, HeldSecret | null>>
  // how: a secret the environment does not hold signs nothing, so its hooks are skipped as those of a secret the settings no longer name
  const signers = createMap<string, readonly HeldSecret[]>(
    settings.hookSecrets.flatMap((secret) => {
      const own = held[secret.variable] as HeldSecret | null
      const before = secret.previous === undefined ? null : (held[secret.previous] as HeldSecret | null)
      return own === null ? [] : [[secret.name, before === null ? [own] : [own, before]] as const]
    })
  )
  const fault = (code: string): void =>
    runtime.report({ type: 'failure', code, name: 'Error', method: null, route: null, path: null, schedule: HOOK_SCHEDULE })
  const finish = async (job: LeasedJob): Promise<void> => {
    if (await queue.complete(job)) registry.jobs.finished('webhooks')
  }
  const post = async (url: string, job: HookJob, secrets: readonly HeldSecret[], turn: AbortSignal): Promise<boolean> => {
    const timeout = new AbortController()
    const timer = clock.setTimeout(() => timeout.abort(), HOOK_TIMEOUT_MS)
    const answered = async (): Promise<boolean> => {
      const answer = await send(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': HOOK_USER_AGENT,
          'X-Forge-Event': job.event,
          'X-Forge-Delivery': job.delivery,
          'X-Forge-Signature-256': signPushEvent(job.body, secrets),
        },
        body: job.body,
        // why: a redirect is a failure, so a receiver cannot send the signed body on to another address
        redirect: 'manual',
        signal: AbortSignal.any([turn, timeout.signal]),
      })
      // why: the answer's body is never read; cancelling it gives the connection back
      await answer.body?.cancel()
      return answer.ok
    }
    // why: an answer that is not 2xx, a failure of the network and an attempt cut at its bound are one outcome, a delivery to try again
    const delivered = await answered().catch(() => false)
    clock.clearTimeout(timer)
    return delivered
  }
  const deliver = async (leased: LeasedJob, turn: AbortSignal): Promise<void> => {
    const job = leased.payload as unknown as HookJob
    const found = await collections.repositories.get(tenant, job.path)
    // why: a path is reused after a deletion and an id never is, so a record of another id at the path is another repository
    const hook =
      found?.value.id === job.repository && !git.closing(job.repository)
        ? await collections.hooks.get(tenant, `${job.repository}/${job.hook}`)
        : null
    if (hook === null) return finish(leased)
    const secrets = signers.get(hook.value.secret)
    if (secrets === undefined || hookUrlProblem(hook.value.url, settings.outbound) !== null) {
      fault(secrets === undefined ? 'hook-secret-missing' : 'hook-url-not-allowed')
      return finish(leased)
    }
    if (await post(hook.value.url, job, secrets, turn)) return finish(leased)
    // why: a worker told to stop leaves a job to its lease, which hands it to the next process, and never spends its backoff on a stop
    if (turn.aborted) return
    if ((await queue.retry(leased)) === 'dead') {
      await runtime.stores.audit.append(tenant, AUDIT.hookDead(job.repository, job.hook, job.delivery))
      fault('hook-dead')
      registry.jobs.finished('webhooks')
    }
  }
  return freeze({
    name: HOOK_SCHEDULE,
    everyMs: HOOK_EVERY_MS,
    maxTurnMs: HOOK_TURN_MS,
    turn: whileHeld(runtime.lease, async ({ signal }: TurnContext) => {
      const leased = await queue.lease(registry.jobs.nameOf('webhooks'), { leaseMs: HOOK_LEASE_MS, limit: HOOK_JOBS_A_TURN })
      // how: every delivery of a turn settles before the turn does, so a stop never leaves one writing to a store that has closed
      const settled = await promiseAllSettled(leased.map((job) => deliver(job, signal)))
      const failed = settled.find((outcome): outcome is PromiseRejectedResult => outcome.status === 'rejected')
      if (failed !== undefined) throw failed.reason
    }),
  })
}
