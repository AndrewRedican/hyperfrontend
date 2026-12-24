import type { ScheduleOptions, TurnContext } from '@hyperfrontend/server'
import type { refsRecorder } from '../pushes/record'
import type { MirrorSetting, RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { repositoryDirectory } from '../data-dir'
import { isRepositoryClosing } from '../git/run'
import { whileHeld } from '../instance'
import { everyRepository } from '../prepare'
import { freeBytesOf } from '../volume'
import { failureCode, failureText, mirrorRemote, mirrorTurnMs } from './remote'
import { readMirrorState, writeMirrorState } from './state'

/** Records a repository's refs once a fetch has changed them, as a push's record does. */
export type RecordRefs = ReturnType<typeof refsRecorder>

/** The name of the schedule that runs pull mirrors. */
export const MIRROR_PULL_SCHEDULE = 'mirror-pull'

/** What a pull that did not run leaves in its state: another holds the repository's lock, or the volume is too full to fetch into. */
export const MIRROR_PULL_SKIPS: readonly string[] = /*#__PURE__*/ freeze(['repository-busy', 'volume-full'])

// note: The longest a timer holds; the background pool's queue is unbounded and each call in it is bounded in time.
const UNBOUNDED_MS = 2147483647

// note: The most bytes of standard output a fetch may print, which is none: what it says goes to its standard error.
const FETCH_BYTES = 65536

/**
 * Builds the schedule that runs pull mirrors. Each turn walks the repositories whose mirror pulls, in the order of their paths and
 * starting after the one the last turn reached, so a turn cut at its limit never starves those late in the order. For each it takes the
 * background slot, then tries the repository's lock without waiting: a repository another holds is left to the next turn with
 * `repository-busy`. Under both it checks the volume's free space, fetches the remote's branches and tags over the repository's own,
 * forced updates and deletions included since the remote is the truth, and records the refs as a push's record does, so the hooks hear
 * of what changed. What a fetch brings in is not judged as a push's pack is: no limit on a push or on its objects applies to it, and
 * neither does the repository's own rule on forced pushes. A host's own refs are never asked for. A fetch that fails leaves Git's exit code and the end of its standard error
 * in the mirror's state and is reported `mirror-pull-failed`. The credential reaches Git as configuration alone, and nothing of it is
 * recorded or reported.
 *
 * @param runtime - The running instance: its settings, its held secrets, its stores, its Git runner and its background pool.
 * @param registry - The registry whose repositories, locks and mirror states the turn reads and writes.
 * @param record - Records a repository's refs, under the lock and the slot the turn holds.
 * @returns The schedule's options, whose turn runs only while the instance holds its lease.
 *
 * @example Starting the turns behind the gate of outbound work
 * ```typescript
 * const pulls = startSchedule(mirrorPullSchedule(runtime, registry, refsRecorder(runtime, registry)), { report, signal, now })
 * ```
 */
export function mirrorPullSchedule(runtime: ForgeRuntime, registry: Registry, record: RecordRefs): ScheduleOptions {
  const { tenant, git } = runtime
  const timeoutMs = runtime.values.time.FORGE_BACKGROUND_TIMEOUT
  const states = { runtime, collections: registry.collections }
  let reached: string | null = null
  const fetched = async (repository: RepositoryRecord, mirror: MirrorSetting, signal: AbortSignal): Promise<string | null> => {
    if (freeBytesOf(runtime.layout.root) < runtime.values.limits.FORGE_MIN_FREE_BYTES) return 'volume-full'
    const remote = mirrorRemote(runtime, mirror)
    if (typeof remote === 'string') return remote
    const result = await git.run({
      args: [
        '--git-dir',
        repositoryDirectory(runtime.layout, repository.id),
        'fetch',
        '--prune',
        '--no-write-fetch-head',
        remote.url,
        '+refs/heads/*:refs/heads/*',
        '+refs/tags/*:refs/tags/*',
      ],
      repository: repository.id,
      timeoutMs,
      capBytes: FETCH_BYTES,
      keepStderr: true,
      signal,
      outbound: true,
      pairs: remote.pairs,
    })
    // why: a fetch that failed may still have moved some refs, so they are recorded whatever its exit code, as a push's are
    await record(repository, 'mirror', { actor: null, pusher: { kind: 'mirror', name: 'pull' } })
    return result.code === 0 ? null : failureText(result, remote.secrets)
  }
  const pull = async (repository: RepositoryRecord, signal: AbortSignal): Promise<void> => {
    const started = runtime.now()
    const before = await readMirrorState(states, repository.id)
    // how: the slot comes first and the lock is only tried, so nothing ever waits for the pool while it holds a lock
    const slot = await runtime.pools.background.acquire(false, UNBOUNDED_MS, signal)
    if (slot === null) return
    const unlock = registry.locks.tryAcquire(repository.id)
    let error: string | null
    try {
      error = unlock === null ? 'repository-busy' : await fetched(repository, repository.mirror as MirrorSetting, signal)
    } catch (thrown) {
      // why: a repository that is closing is pulled no more, and a turn told to stop records nothing of the call it cut
      if (isRepositoryClosing(thrown) || signal.aborted) return
      error = failureCode(thrown)
    } finally {
      unlock?.()
      slot()
    }
    const written = await writeMirrorState(states, repository.id, before.version, {
      ...before.state,
      lastAttemptAt: started,
      lastSuccessAt: error === null ? runtime.now() : before.state.lastSuccessAt,
      lastError: error,
    })
    if (written && error !== null && !MIRROR_PULL_SKIPS.includes(error)) {
      runtime.report({
        type: 'failure',
        code: 'mirror-pull-failed',
        name: 'Error',
        method: null,
        route: null,
        path: null,
        schedule: MIRROR_PULL_SCHEDULE,
      })
    }
  }
  return freeze({
    name: MIRROR_PULL_SCHEDULE,
    everyMs: runtime.values.time.FORGE_MIRROR_PULL_EVERY,
    maxTurnMs: mirrorTurnMs(timeoutMs),
    turn: whileHeld(runtime.lease, async ({ signal }: TurnContext) => {
      const pulling = (await everyRepository(registry.collections, tenant)).filter((repository) => repository.mirror?.direction === 'pull')
      const pathOf = (repository: RepositoryRecord): string => `${repository.namespace}/${repository.name}`
      const last = reached
      const later = (repository: RepositoryRecord): boolean => last === null || pathOf(repository) > last
      for (const repository of [...pulling.filter(later), ...pulling.filter((entry) => !later(entry))]) {
        if (signal.aborted) return
        reached = pathOf(repository)
        await pull(repository, signal)
      }
    }),
  })
}
