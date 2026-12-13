import type { RetryPolicy, ScheduleOptions, TurnContext } from '@hyperfrontend/server'
import type { LeasedJob } from '@hyperfrontend/server/store'
import type { GitResult } from '../git/run'
import type { ForgeJobs } from '../jobs'
import type { MirrorSetting, RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import type { MirrorPush } from './plan'
import type { MirrorRemote } from './remote'
import type { MirrorStateDocument } from './state'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { assign, entries, freeze, fromEntries, hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { AUDIT } from '../audit'
import { repositoryDirectory } from '../data-dir'
import { isRepositoryClosing } from '../git/run'
import { whileHeld } from '../instance'
import { batchesOf, planMirror, pushArguments, readPushReport, readRefLines } from './plan'
import { failureCode, failureText, mirrorLeaseMs, mirrorRemote, mirrorTurnMs } from './remote'
import { listed, mirroredFits, MOST_MIRRORED, readMirrorState, writeMirrorState } from './state'

/** A mirror job's payload, as a recorded push or an owner's request enqueues it: one run for one repository. */
interface MirrorJob {
  /** The repository's id. */
  readonly repository: string
  /** The repository's path when the job was enqueued. */
  readonly path: string
}

/** A run's failure: what its state records, and whether the job is tried again. */
interface MirrorFailure extends Error {
  /** `false` for a failure no later attempt can mend. */
  readonly retry: boolean
}

/** What a run that reached the remote found and did. */
interface Reconciled {
  /** What the remote now holds of Forge's own, by ref. */
  readonly mirrored: ReadonlyMap<string, string>
  /** The refs left alone because the remote moved by itself, each with the remote's object id or `null`. */
  readonly diverged: ReadonlyMap<string, string | null>
  /** The refs the remote holds that Forge never mirrored. */
  readonly extra: readonly string[]
  /** How many refs the remote took. */
  readonly updated: number
  /** What a refused or unanswered push left to say, or `null`. */
  readonly error: string | null
}

/** The name of the schedule that runs push mirrors. */
export const MIRROR_PUSH_SCHEDULE = 'mirror-push'

/** How often the worker looks for a due run, in milliseconds. */
export const MIRROR_PUSH_EVERY_MS = 1000

// note: The longest a timer holds; the background pool's queue is unbounded and each call in it is bounded in time.
const UNBOUNDED_MS = 2147483647

// note: The most bytes one call's output may hold: what a read of every ref takes, as a recorded push reads them.
const READ_BYTES = 16777216

// note: What a diverged ref adds to the state beside its name: an object id of 64 characters at most, its quotes and its separators.
const DIVERGED_BYTES = 70

/**
 * Builds the policy a mirror job is enqueued under, which the queue keeps for the life of the job: ten attempts, the wait doubling from
 * 10 s up to ten minutes, a fifth of each wait left to chance.
 *
 * @returns The policy, frozen.
 *
 * @example The policy of every mirror job
 * ```typescript
 * mirrorPushRetryPolicy() // { attempts: 10, baseMs: 10000, factor: 2, capMs: 600000, jitter: 0.2 }
 * ```
 */
export function mirrorPushRetryPolicy(): RetryPolicy {
  return freeze({ attempts: 10, baseMs: 10000, factor: 2, capMs: 600000, jitter: 0.2 })
}

/**
 * Asks for one run of a repository's push mirror, unless one is already waiting: the key `mirror-pending:<id>` is set first, and a job is
 * enqueued only by whoever set it, so a burst of pushes wakes the mirror once.
 *
 * @param runtime - The instance's tenant and stores.
 * @param jobs - The instance's queues.
 * @param record - The repository whose mirror pushes.
 * @returns A promise that settles once the run is asked for or found waiting.
 *
 * @example A reconciliation as soon as an owner sets a push mirror
 * ```typescript
 * await wakeMirrorPush(runtime, registry.jobs, record)
 * ```
 */
export async function wakeMirrorPush(
  runtime: Pick<ForgeRuntime, 'tenant' | 'stores'>,
  jobs: Pick<ForgeJobs, 'enqueue'>,
  record: Pick<RepositoryRecord, 'id' | 'namespace' | 'name'>
): Promise<void> {
  if (await runtime.stores.keyValue.compareAndSet(runtime.tenant, `mirror-pending:${record.id}`, null, createTextEncoder().encode('1'))) {
    await jobs.enqueue(
      'mirror-push',
      { repository: record.id, path: `${record.namespace}/${record.name}` },
      { retry: mirrorPushRetryPolicy() }
    )
  }
}

/**
 * Builds the schedule that runs push mirrors, one job a turn. A run reconciles the whole repository with its remote: it reads Forge's
 * branches and tags and the remote's, decides each ref by what was last mirrored, and sends what is Forge's to send in pushes of at most
 * a hundred refs, each ref under a lease on the value the remote is expected to hold. A ref the remote moved by itself is never
 * overwritten: it is listed as diverged and reported once per value, and the rest keeps mirroring. A ref the remote refuses for any
 * other reason, as a host that keeps some refs from some credentials does, is no divergence: it fails the run, which is tried again by
 * the job's policy. More refs than a state holds, a URL the settings no longer allow and a credential they no longer hold end it at
 * once. The credential reaches Git as configuration alone, and nothing of it is recorded or reported.
 *
 * @param runtime - The running instance: its settings, its held secrets, its stores, its Git runner and its background pool.
 * @param registry - The registry whose repositories, mirror states and queues the worker reads and writes.
 * @returns The schedule's options, whose turn runs only while the instance holds its lease.
 *
 * @example Starting the worker behind the gate of outbound work
 * ```typescript
 * const mirrors = startSchedule(mirrorPushSchedule(runtime, registry), { report: runtime.report, signal: runtime.signal, now: runtime.now })
 * ```
 */
export function mirrorPushSchedule(runtime: ForgeRuntime, registry: Registry): ScheduleOptions {
  const { tenant, git } = runtime
  const queue = runtime.stores.jobs
  const timeoutMs = runtime.values.time.FORGE_BACKGROUND_TIMEOUT
  const states = { runtime, collections: registry.collections }
  const failed = (text: string, retry: boolean): MirrorFailure => assign(createError(text), { retry })
  const fault = (code: string): void =>
    runtime.report({ type: 'failure', code, name: 'Error', method: null, route: null, path: null, schedule: MIRROR_PUSH_SCHEDULE })
  const finish = async (job: LeasedJob): Promise<void> => {
    if (await queue.complete(job)) registry.jobs.finished('mirror-push')
  }
  // how: the one background slot is taken for each call and given back after it, so a backup's bundles and a mirror's calls take turns
  const call = async (id: string, args: readonly string[], signal: AbortSignal, remote: MirrorRemote | null): Promise<GitResult> => {
    const slot = await runtime.pools.background.acquire(false, UNBOUNDED_MS, signal)
    if (slot === null) throw createError('git-aborted')
    try {
      return await git.run({
        args: ['--git-dir', repositoryDirectory(runtime.layout, id), ...args],
        repository: id,
        timeoutMs,
        capBytes: READ_BYTES,
        keepStderr: true,
        signal,
        outbound: remote !== null,
        pairs: remote?.pairs ?? [],
      })
    } finally {
      slot()
    }
  }
  const reconcile = async (id: string, mirror: MirrorSetting, before: MirrorStateDocument, signal: AbortSignal): Promise<Reconciled> => {
    const remote = mirrorRemote(runtime, mirror)
    if (typeof remote === 'string') throw failed(remote, false)
    const said = (result: GitResult): string => failureText(result, remote.secrets)
    const local = await call(id, ['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads/', 'refs/tags/'], signal, null)
    if (local.code !== 0) throw failed(said(local), true)
    const mine = readRefLines(local.stdout.toString('utf8'), ' ')
    if (mine.size > MOST_MIRRORED) throw failed('too-many-refs', false)
    const listing = await call(id, ['ls-remote', '--heads', '--tags', remote.url], signal, remote)
    if (listing.code !== 0) throw failed(said(listing), true)
    const plan = planMirror(mine, readRefLines(listing.stdout.toString('utf8'), '\t'), before.lastMirrored)
    const diverged = createMap<string, string | null>(plan.deleted.map((ref) => [ref, null]))
    const pushes: MirrorPush[] = [...plan.pushes]
    for (const check of plan.checks) {
      const ancestry = await call(id, ['merge-base', '--is-ancestor', check.remote, check.local], signal, null)
      // how: 0 says the remote's commit is an ancestor of Forge's; 1 says it is not, and 128 that Forge does not hold it at all
      if (ancestry.code === 0) pushes.push({ ref: check.ref, local: check.local, expect: check.remote })
      else if (ancestry.code === 1 || ancestry.code === 128) diverged.set(check.ref, check.remote)
      else throw failed(said(ancestry), true)
    }
    const mirrored = createMap<string, string>(entries(before.lastMirrored).filter(([ref]) => !plan.gone.includes(ref)))
    for (const [ref, object] of plan.same) mirrored.set(ref, object)
    // why: judged before anything is sent, on the most the state could come to hold, so the remote never gets ahead of what Forge can record
    const most = [...mirrored, ...pushes.flatMap((push) => (push.local === null ? [] : [[push.ref, push.local] as const]))]
    if (!mirroredFits(fromEntries(most))) throw failed('too-many-refs', false)
    let updated = 0
    let error: string | null = null
    for (const batch of batchesOf(pushes.sort((left, right) => (left.ref < right.ref ? -1 : 1)))) {
      // how: never atomic, so a ref the remote refuses does not hold back the others
      const sent = await call(id, ['push', '--porcelain', remote.url, ...batch.flatMap((push) => pushArguments(push))], signal, remote)
      const report = readPushReport(sent.stdout.toString('utf8'))
      for (const push of batch) {
        if (report.stale.includes(push.ref)) diverged.set(push.ref, null)
        else if (!report.taken.includes(push.ref)) error = said(sent)
        else if (push.local === null) mirrored.delete(push.ref)
        else mirrored.set(push.ref, push.local)
      }
      updated += report.taken.length
      // why: a push that reported no ref at all never reached the remote, and the pushes after it would not either
      if (report.taken.length + report.stale.length + report.refused.length === 0) break
    }
    return { mirrored, diverged, extra: plan.extra, updated, error }
  }
  const run = async (leased: LeasedJob, signal: AbortSignal): Promise<void> => {
    const job = leased.payload as unknown as MirrorJob
    // why: the mark goes before the run starts, so a push that lands while it runs asks for another
    await runtime.stores.keyValue.delete(tenant, `mirror-pending:${job.repository}`)
    const record = (await registry.collections.repositories.get(tenant, job.path))?.value
    // why: a path is reused after a deletion and an id never is, so a record of another id at the path is another repository
    if (record?.id !== job.repository || record.mirror?.direction !== 'push' || git.closing(record.id)) return finish(leased)
    const started = runtime.now()
    const before = await readMirrorState(states, record.id)
    let done: Reconciled | null = null
    let failure: MirrorFailure | null = null
    try {
      done = await reconcile(record.id, record.mirror, before.state, signal)
    } catch (error) {
      // why: a call refused because its repository is closing ends the job without effect, and a worker told to stop leaves it to its lease
      if (isRepositoryClosing(error)) return finish(leased)
      if (signal.aborted) return
      const code = failureCode(error)
      // how: output past the bound of a read is more refs than a state holds, which no later attempt mends
      failure =
        error instanceof Error && hasOwn(error, 'retry')
          ? (error as MirrorFailure)
          : failed(code === 'git-output-too-large' ? 'too-many-refs' : code, code !== 'git-output-too-large')
    }
    const names = done === null ? [] : [...done.diverged.keys()].sort()
    const kept = listed(names, () => DIVERGED_BYTES)
    const diverged = fromEntries(kept.map((ref) => [ref, (done as Reconciled).diverged.get(ref) as string | null]))
    const next: MirrorStateDocument =
      done === null
        ? { ...before.state, lastAttemptAt: started, lastError: (failure as MirrorFailure).message }
        : {
            schema: 1,
            lastMirrored: fromEntries(done.mirrored),
            diverged,
            divergedCount: names.length,
            extra: listed(done.extra, () => 0),
            extraCount: done.extra.length,
            lastAttemptAt: started,
            lastSuccessAt: done.error === null ? runtime.now() : before.state.lastSuccessAt,
            lastError: done.error,
          }
    // why: nothing is written for a repository that is closing or a mirror an owner replaced meanwhile, and the run then ends without effect
    if (!(await writeMirrorState(states, record.id, before.version, next))) return finish(leased)
    if (done !== null) {
      await runtime.stores.audit.append(tenant, AUDIT.mirrorPush(record.id, done.updated, names.length, done.extra.length))
      // how: a ref is news when it enters the list or the remote's value changed there, never again for the same value
      if (kept.some((ref) => !hasOwn(before.state.diverged, ref) || before.state.diverged[ref] !== diverged[ref])) fault('mirror-diverged')
      if (done.error === null) return finish(leased)
    }
    if (failure?.retry === false) {
      fault('mirror-push-failed')
      return finish(leased)
    }
    const dead = (await queue.retry(leased)) === 'dead'
    fault(dead ? 'mirror-push-dead' : 'mirror-push-failed')
    if (dead) registry.jobs.finished('mirror-push')
  }
  return freeze({
    name: MIRROR_PUSH_SCHEDULE,
    everyMs: MIRROR_PUSH_EVERY_MS,
    maxTurnMs: mirrorTurnMs(timeoutMs),
    turn: whileHeld(runtime.lease, async ({ signal }: TurnContext) => {
      const [leased] = await queue.lease(registry.jobs.nameOf('mirror-push'), { leaseMs: mirrorLeaseMs(timeoutMs) })
      if (leased !== undefined) await run(leased, signal)
    }),
  })
}
