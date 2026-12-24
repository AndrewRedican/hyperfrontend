import type { ScheduleOptions, TurnContext } from '@hyperfrontend/server'
import type { MetadataDocument } from '@hyperfrontend/server/store'
import type { GitResult } from './git/run'
import type { RecordRefs } from './mirror/pull'
import type { RepositoryRecord, TokenRecord } from './registry/documents'
import type { Registry } from './registry/registry'
import type { ForgeRuntime } from './runtime'
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { AUDIT } from './audit'
import { repositoryDirectory } from './data-dir'
import { isRepositoryClosing } from './git/run'
import { whileHeld } from './instance'
import { everyRepository } from './prepare'
import { bumpCounter } from './registry/documents'
import { collaborationsOf, finishDeletions } from './registry/profiles'

/** The name of the schedule that maintains the repositories. */
export const MAINTENANCE_SCHEDULE = 'maintenance'

/** How often a turn of maintenance runs: every six hours. */
export const MAINTENANCE_EVERY_MS = 21600000

// note: The least a turn may run, and the background calls it is sized for when an instance raises their bound.
const TURN_FLOOR_MS = 3600000
const CALLS_A_TURN = 3

// note: The longest a timer holds; the background pool's queue is unbounded and each call in it is bounded in time.
const UNBOUNDED_MS = 2147483647

// note: The most bytes of standard output a call of maintenance may print: `gc --quiet` prints none and `count-objects -v` eight short lines.
const OUTPUT_BYTES = 65536

const DAY_MS = 86400000

/** How many days after it expired maintenance deletes a token, whoever's it is: long enough for an owner to trace a failing client to it. */
export const EXPIRED_TOKEN_DAYS = 30

// note: What this one call packs with. Each pair comes after the instance's own and wins over it, so `gc.auto` stays 0 in every other child and no push or fetch ever packs. In the foreground the call's time limit, the background slot and the stop of the service hold the work; one thread, a 64 MiB window and a 32 MiB delta cache bound its memory.
const GC_PAIRS: readonly string[] = /*#__PURE__*/ freeze([
  '-c',
  'gc.auto=6700',
  '-c',
  'gc.autoDetach=false',
  '-c',
  'pack.threads=1',
  '-c',
  'pack.windowMemory=64m',
  '-c',
  'pack.deltaCacheSize=32m',
])

// note: The lines of `count-objects -v` that make up a repository's size on disk, each in KiB: loose objects, packs and garbage.
const SIZE_LINES: readonly string[] = /*#__PURE__*/ freeze(['size', 'size-pack', 'size-garbage'])

// note: A deleted repository in the trash: its id, then the instance's time when it was deleted, in milliseconds.
const TRASHED = /^[0-9a-f]{32}-(\d{1,16})\.git$/

/**
 * Removes what a cut push and a cut fetch leave in a repository's object store: every quarantine directory of a push
 * (`objects/tmp_objdir-incoming-*`) and every temporary file of a pack being written (`objects/pack/tmp_*`). It is called under the
 * repository's lock and the background slot, where no push, no fetch and no repack of that repository runs, so each one found is a cut
 * call's and none is judged by its age. `gc --auto` removes such files only on a turn that packs, and only those older than two weeks.
 *
 * @param directory - The bare repository's directory.
 */
function removeLeftovers(directory: string): void {
  const objects = join(directory, 'objects')
  for (const entry of readdirSync(objects)) {
    if (entry.startsWith('tmp_objdir-incoming-')) rmSync(join(objects, entry), { recursive: true, force: true })
  }
  const packs = join(objects, 'pack')
  for (const entry of readdirSync(packs)) {
    if (entry.startsWith('tmp_')) rmSync(join(packs, entry), { force: true })
  }
}

/**
 * Reads a repository's size on disk from what `git count-objects -v` prints.
 *
 * @param output - The call's standard output.
 * @returns The bytes of its loose objects, its packs and its garbage together.
 */
function sizeOf(output: string): number {
  return output.split(/\r?\n/).reduce((bytes, line) => {
    const [name, kibibytes] = line.split(': ')
    return SIZE_LINES.includes(name as string) ? bytes + Number(kibibytes) * 1024 : bytes
  }, 0)
}

/**
 * Builds the schedule that maintains the repositories, every six hours and without memory, so its first turn runs as soon as it is
 * started. Each turn walks the repositories in the order of their paths, starting after the one the last turn reached, so a turn cut at
 * its limit never starves those late in the order. For each: under its lock, which is only tried after the background slot is had, what
 * a cut push or fetch left in its object store is removed and its refs are reconciled; a repository another holds keeps that step for
 * the next turn. Then, without the lock, so that a push never waits for it, Git packs the repository when it holds enough loose objects
 * or packs, in the foreground and bounded in memory; then its size on disk is measured into its record. A repository that is being
 * deleted is left alone, and one whose step fails is reported `maintenance-failed` and left to the next turn. After the repositories,
 * the trash loses what was deleted longer ago than `limits.trashDays`; a profile's deletion that a cut left after its profile went is
 * finished; and the profiles lose those that are no owner's, are not being deleted, hold no live token, collaborate on nothing and last
 * signed in longer ago than `limits.profileIdleDays`, with the expired tokens they held. Last, every
 * token that expired more than 30 days ago is deleted, whoever's it is. A token is pruned index entry first, then record, each compared on
 * its version, and audited `token.prune` with its name when its record's deletion was the turn's own; a record a cut turn left without
 * its entry is pruned by the next.
 *
 * @param runtime - The running instance: its limits, its stores, its Git runner and its background pool.
 * @param registry - The registry whose repositories, locks, profiles and tokens the turn reads and writes.
 * @param record - Records a repository's refs, under the lock and the slot the turn holds.
 * @returns The schedule's options, whose turn runs only while the instance holds its lease.
 *
 * @example Starting the turns once the boot's preparation has ended
 * ```typescript
 * const maintenance = startSchedule(maintenanceSchedule(runtime, registry, record), { report, signal, now })
 * ```
 */
export function maintenanceSchedule(runtime: ForgeRuntime, registry: Registry, record: RecordRefs): ScheduleOptions {
  const { tenant, git, layout, limits } = runtime
  const { collections } = registry
  const timeoutMs = runtime.values.time.FORGE_BACKGROUND_TIMEOUT
  let reached: string | null = null
  const pathOf = (repository: RepositoryRecord): string => `${repository.namespace}/${repository.name}`
  // how: the one background slot is taken for each step and given back after it, so a mirror's call or a backup's bundle runs between two of them
  const slotted = async <Value>(signal: AbortSignal, work: () => Promise<Value>): Promise<Value> => {
    const slot = await runtime.pools.background.acquire(false, UNBOUNDED_MS, signal)
    if (slot === null) throw createError('git-aborted')
    try {
      return await work()
    } finally {
      slot()
    }
  }
  const call = (repository: RepositoryRecord, args: readonly string[], signal: AbortSignal): Promise<GitResult> =>
    slotted(signal, async () => {
      const result = await git.run({ args, repository: repository.id, timeoutMs, capBytes: OUTPUT_BYTES, signal })
      if (result.code !== 0) throw createError('git-failed')
      return result
    })
  const underLock = (repository: RepositoryRecord, directory: string, signal: AbortSignal): Promise<void> =>
    // how: the slot comes first and the lock is only tried, so nothing ever waits for the pool while it holds a lock
    slotted(signal, async () => {
      const unlock = registry.locks.tryAcquire(repository.id)
      if (unlock === null) return
      try {
        removeLeftovers(directory)
        await record(repository, 'reconcile', { actor: null, pusher: { kind: 'unknown' } })
      } finally {
        unlock()
      }
    })
  const measure = async (repository: RepositoryRecord, directory: string, signal: AbortSignal): Promise<void> => {
    const counted = await call(repository, ['--git-dir', directory, 'count-objects', '-v'], signal)
    const stored = await collections.repositories.get(tenant, pathOf(repository))
    // why: a deletion that began beside the count must find the record as it read it, and a record deleted or made again is no longer this repository's
    if (stored === null || stored.value.id !== repository.id || git.closing(repository.id)) return
    // how: a change an owner made beside the count wins the compare, and the next turn measures again
    await collections.repositories.put(
      tenant,
      pathOf(repository),
      { ...stored.value, sizeBytes: sizeOf(counted.stdout.toString('utf8')), sizeMeasuredAt: runtime.now() },
      stored.version
    )
  }
  const maintain = async (repository: RepositoryRecord, signal: AbortSignal): Promise<void> => {
    const directory = repositoryDirectory(layout, repository.id)
    // why: a record without its directory was reported when the instance started, and no Git call can serve it
    if (!existsSync(directory)) return
    await underLock(repository, directory, signal)
    await call(repository, [...GC_PAIRS, '--git-dir', directory, 'gc', '--auto', '--quiet'], signal)
    await measure(repository, directory, signal)
  }
  const emptyTrash = (): void => {
    const before = runtime.now() - limits.trashDays * DAY_MS
    for (const entry of readdirSync(layout.trash)) {
      const deletedAt = TRASHED.exec(entry)?.[1]
      if (deletedAt !== undefined && Number(deletedAt) < before) rmSync(join(layout.trash, entry), { recursive: true, force: true })
    }
  }
  // how: the index entry goes first, so a cut between the two deletions leaves an expired record without an entry, which the walk of every token prunes at the next turn
  const pruneToken = async (token: MetadataDocument<TokenRecord>): Promise<void> => {
    const { value } = token
    const entry = await collections.tokenOwners.get(tenant, `${value.profile}/${value.id}`)
    if (entry !== null) await collections.tokenOwners.delete(tenant, entry.id, entry.version)
    // why: a deletion that lost its compare was another's, which got there first and is not audited again
    if (!(await collections.tokens.delete(tenant, token.id, token.version))) return
    await runtime.stores.audit.append(
      tenant,
      AUDIT.token('token.prune', null, value.id, value.profile, value.scopes, value.expiresAt, 'maintenance', value.name)
    )
  }
  const dropTokensOf = async (profile: string, now: number, signal: AbortSignal): Promise<void> => {
    let after: string | undefined
    do {
      const page = await collections.tokenOwners.list(tenant, {
        prefix: `${profile}/`,
        limit: 200,
        ...(after === undefined ? {} : { after }),
      })
      for (const entry of page.data) {
        if (signal.aborted) return
        const token = await collections.tokens.get(tenant, entry.value.digest)
        if (token === null) await collections.tokenOwners.delete(tenant, entry.id, entry.version)
        // why: a live token here was made beside the walk, and both it and its entry are left
        else if (token.value.expiresAt <= now) await pruneToken(token)
      }
      after = page.after
    } while (after !== undefined)
  }
  const dropExpiredTokens = async (signal: AbortSignal): Promise<void> => {
    const before = runtime.now() - EXPIRED_TOKEN_DAYS * DAY_MS
    let after: string | undefined
    do {
      const page = await collections.tokens.list(tenant, { limit: 200, ...(after === undefined ? {} : { after }) })
      for (const token of page.data) {
        if (signal.aborted) return
        if (token.value.expiresAt < before) await pruneToken(token)
      }
      after = page.after
    } while (after !== undefined)
  }
  const dropIdleProfiles = async (signal: AbortSignal): Promise<void> => {
    const now = runtime.now()
    const before = now - limits.profileIdleDays * DAY_MS
    let after: string | undefined
    do {
      const page = await collections.profiles.list(tenant, { limit: 200, ...(after === undefined ? {} : { after }) })
      for (const profile of page.data) {
        if (signal.aborted) return
        const { issuer, subject, lastSignInAt } = profile.value
        if (
          lastSignInAt >= before ||
          runtime.settings.owners.some((owner) => owner.issuer === issuer && owner.subject === subject) ||
          // why: a profile being deleted is counted out by its deletion, never twice
          (await collections.profileDeletions.get(tenant, profile.id)) !== null ||
          (await registry.tokens.liveOf(profile.id)).length > 0 ||
          (await collaborationsOf(collections, tenant, profile.id)).length > 0
        ) {
          continue
        }
        // why: a sign-in beside this turn wrote the profile again, and the lost compare keeps both it and its count
        if (await collections.profiles.delete(tenant, profile.id, profile.version)) {
          await bumpCounter(collections.counters, tenant, 'profiles', -1, null)
          await dropTokensOf(profile.id, now, signal)
        }
      }
      after = page.after
    } while (after !== undefined)
  }
  return freeze({
    name: MAINTENANCE_SCHEDULE,
    everyMs: MAINTENANCE_EVERY_MS,
    maxTurnMs: max(TURN_FLOOR_MS, CALLS_A_TURN * timeoutMs),
    turn: whileHeld(runtime.lease, async ({ signal }: TurnContext) => {
      const repositories = await everyRepository(collections, tenant)
      const last = reached
      const later = (repository: RepositoryRecord): boolean => last === null || pathOf(repository) > last
      for (const repository of [...repositories.filter(later), ...repositories.filter((entry) => !later(entry))]) {
        if (signal.aborted) return
        reached = pathOf(repository)
        try {
          await maintain(repository, signal)
        } catch (thrown) {
          // why: a turn told to stop reports nothing of the call it cut, and a repository that is closing is maintained no more
          if (signal.aborted) return
          if (isRepositoryClosing(thrown)) continue
          runtime.report({
            type: 'failure',
            code: 'maintenance-failed',
            name: 'Error',
            method: null,
            route: null,
            path: null,
            schedule: MAINTENANCE_SCHEDULE,
          })
        }
      }
      if (signal.aborted) return
      emptyTrash()
      await finishDeletions({ collections, tenant, audit: runtime.stores.audit }, runtime.now(), signal)
      if (signal.aborted) return
      await dropIdleProfiles(signal)
      if (signal.aborted) return
      await dropExpiredTokens(signal)
    }),
  })
}
