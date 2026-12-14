import type { OpenedBackups } from '../backup/open'
import type { BackupManifest } from '../backup/set'
import type { BackupStore } from '../backup/store'
import type { ApiHandler } from './registry'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { everyObject, fetchManifest, SET_ID, SET_KEYS, setsOf } from '../backup/set'
import { apiAnswer, pageQuery, refusal } from './bodies'

/** A set as the owner's API answers it. */
interface SetAnswer {
  /** The set's id. */
  readonly set: string
  /** Whether it has its manifest, without which it is never restored. */
  readonly complete: boolean
  /** When its turn started by its manifest, or `null` for an incomplete set. */
  readonly startedAt: number | null
  /** The objects it holds beside its marker and its manifest. */
  readonly objects: number
  /** Their bytes. */
  readonly bytes: number
}

/**
 * Describes a complete set from its manifest alone.
 *
 * @param manifest - What the set's turn wrote last, which names every object of the set.
 * @returns The set, its objects counted from what the manifest names.
 */
function completeSet(manifest: BackupManifest): SetAnswer {
  const stored = [...manifest.repositories.map((entry) => entry.bundle), manifest.database].flatMap((object) =>
    object === null ? [] : [object]
  )
  return {
    set: manifest.set,
    complete: true,
    startedAt: manifest.startedAt,
    objects: stored.length,
    bytes: stored.reduce((sum, object) => sum + object.size, 0),
  }
}

/**
 * Describes a set without a manifest by listing its objects, which retention keeps to the sets of the last 48 h.
 *
 * @param store - The backup store.
 * @param set - The set's id.
 * @param signal - What cuts the listing short.
 * @returns The set, its objects counted from the store.
 */
async function incompleteSet(store: BackupStore, set: string, signal: AbortSignal): Promise<SetAnswer> {
  const objects = await everyObject(store, SET_KEYS.objects(set), signal)
  return { set, complete: false, startedAt: null, objects: objects.length, bytes: objects.reduce((sum, object) => sum + object.size, 0) }
}

/**
 * Builds the handlers of the owner's API for backups: list the sets the store holds, complete or not, a page at a time in the order of
 * their ids, and run a backup now, outside the schedule. The listing reads one page of markers after the cursor, so a request never
 * lists more markers than a store's page holds. Without a store, which is also the state of an instance whose outbound work is off, the
 * listing answers no target and the run is refused.
 *
 * @param opened - The instance's backups, or their absence.
 * @returns The handlers, by route name.
 *
 * @example The backup routes beside the registry's
 * ```typescript
 * const routes = apiRoutes(runtime, identity, limits, backupHandlers(openBackups(runtime, registry)))
 * ```
 */
export function backupHandlers(opened: OpenedBackups): Readonly<Record<string, ApiHandler>> {
  const { store, backups } = opened
  return freeze<Readonly<Record<string, ApiHandler>>>({
    listBackups: async (request, { signal }) => {
      const { limit, cursor } = pageQuery(request, 'after')
      if (cursor !== undefined && !SET_ID.test(cursor)) throw refusal(400, 'invalid', 'after')
      if (store === null) return apiAnswer(200, { target: null, sets: [], next: null })
      // how: a store's page may hold fewer sets than the answer's, or none, so pages are read until one more set than the answer holds is seen or none is left
      const ids: string[] = []
      let after = cursor === undefined ? null : SET_KEYS.marker(cursor)
      do {
        const page = await store.list(SET_KEYS.markers, after, signal)
        ids.push(...setsOf(page.objects, SET_KEYS.markers, '').map(([set]) => set))
        after = page.next
      } while (after !== null && ids.length <= limit)
      const sets: SetAnswer[] = []
      for (const set of ids.slice(0, limit)) {
        const manifest = await fetchManifest(store, set, signal)
        sets.push(manifest === null ? await incompleteSet(store, set, signal) : completeSet(manifest))
      }
      return apiAnswer(200, { target: opened.target, sets, next: ids.length > limit ? (ids[limit - 1] as string) : null })
    },
    runBackup: async () => {
      if (backups === null) throw refusal(409, 'backup-off')
      const set = await backups.start().catch(() => {
        throw refusal(503, 'backup-failed')
      })
      if (set === null) throw refusal(409, 'backup-running')
      return apiAnswer(202, { set })
    },
  })
}
