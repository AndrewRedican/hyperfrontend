import type { MirrorState, RegistryCollections } from '../registry/documents'
import type { ForgeRuntime } from '../runtime'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A mirror's state, by repository id: what its last runs did and found. */
export type MirrorStateDocument = {
  /** Always 1. */
  readonly schema: 1
  /** What a push mirror last knew the remote to hold of Forge's own: ref name to object id. Empty for a pull mirror. */
  readonly lastMirrored: Readonly<Record<string, string>>
  /** The refs a push mirror will not overwrite, each with the object id the remote holds, or `null` where the remote lacks the ref or its value is not known; the first 1,000 by name. */
  readonly diverged: Readonly<Record<string, string | null>>
  /** How many refs diverged, those left out of `diverged` included. */
  readonly divergedCount: number
  /** The refs the remote holds that Forge never mirrored; the first 1,000 by name. */
  readonly extra: readonly string[]
  /** How many such refs there are, those left out of `extra` included. */
  readonly extraCount: number
  /** When the mirror last ran, or `null`. */
  readonly lastAttemptAt: number | null
  /** When it last ran without a failure, or `null`. */
  readonly lastSuccessAt: number | null
  /** What its last run failed with, or `null`: a code, or Git's exit code and the end of its standard error. Never a credential. */
  readonly lastError: string | null
}

/** What a mirror's state is read and written through. */
export interface MirrorStateDeps {
  /** The instance's tenant and its Git runner, which holds the closing marks. */
  readonly runtime: Pick<ForgeRuntime, 'tenant' | 'git'>
  /** The registry's collections. */
  readonly collections: Pick<RegistryCollections, 'mirrorState'>
}

/** The most refs a mirror's state keeps one by one in `lastMirrored`. */
export const MOST_MIRRORED = 10000

/** The most bytes of `lastMirrored` as JSON: half the 4 MiB a store takes in one document, since a ref's name has no bound of Git's own. */
export const MIRRORED_BYTES = 2097152

/** The most names `diverged` and `extra` each keep. */
export const MOST_LISTED = 1000

/** The most bytes of names `diverged` and `extra` each keep as JSON, so the whole state stays under a store's bound on one document. */
export const LISTED_BYTES = 524288

/** The state of a mirror that has not run. */
export const EMPTY_MIRROR_STATE: MirrorStateDocument = /*#__PURE__*/ freeze({
  schema: 1,
  lastMirrored: /*#__PURE__*/ freeze({}),
  diverged: /*#__PURE__*/ freeze({}),
  divergedCount: 0,
  extra: /*#__PURE__*/ freeze([]),
  extraCount: 0,
  lastAttemptAt: null,
  lastSuccessAt: null,
  lastError: null,
})

/**
 * Tells whether a map of mirrored refs is one a state may hold: at most 10,000 names and 2,097,152 bytes of JSON.
 *
 * @param mirrored - Ref name to object id.
 * @returns `true` within both bounds.
 *
 * @example A map of one ref
 * ```typescript
 * mirroredFits({ 'refs/heads/main': '1de61db98e4fb143d671656221295fc1a281fde0' }) // true
 * ```
 */
export function mirroredFits(mirrored: Readonly<Record<string, string>>): boolean {
  return keys(mirrored).length <= MOST_MIRRORED && createTextEncoder().encode(stringify(mirrored)).length <= MIRRORED_BYTES
}

/**
 * Cuts a list of refs to what a state keeps of it: the first names in order, at most 1,000 and 524,288 bytes of JSON. The caller keeps
 * the whole count beside it.
 *
 * @param names - The refs' names, in order.
 * @param bytesOf - How many bytes one name adds to the state beside its own text, such as the object id kept with it.
 * @returns The names kept.
 *
 * @example The first thousand of two thousand names
 * ```typescript
 * listed(names, () => 0).length // 1000
 * ```
 */
export function listed(names: readonly string[], bytesOf: (name: string) => number): readonly string[] {
  const encoder = createTextEncoder()
  const kept: string[] = []
  let bytes = 0
  for (const name of names) {
    bytes += encoder.encode(stringify(name)).length + bytesOf(name)
    if (kept.length === MOST_LISTED || bytes > LISTED_BYTES) break
    kept.push(name)
  }
  return kept
}

/** A mirror's state as it was read, with the version a write is held to. */
export interface StoredMirrorState {
  /** The state, or that of a mirror that has not run when none is stored. */
  readonly state: MirrorStateDocument
  /** The version of the document read, or `null` when none is stored. */
  readonly version: number | null
}

/**
 * Reads a mirror's state.
 *
 * @param deps - The tenant and the collections.
 * @param id - The repository's id.
 * @returns The state, or that of a mirror that has not run when none is stored, with the version a later write is held to.
 *
 * @example The failure a mirror last recorded
 * ```typescript
 * const { state } = await readMirrorState({ runtime, collections }, repository.id)
 * state.lastError // 'repository-busy'
 * ```
 */
export async function readMirrorState(deps: MirrorStateDeps, id: string): Promise<StoredMirrorState> {
  const stored = await deps.collections.mirrorState.get(deps.runtime.tenant, id)
  return stored === null
    ? { state: EMPTY_MIRROR_STATE, version: null }
    : { state: { ...EMPTY_MIRROR_STATE, ...stored.value } as MirrorStateDocument, version: stored.version }
}

/**
 * Writes a mirror's state at the end of a run, against the version the run read when it started. Nothing is written for a repository
 * that is closing, since no document may appear for an id once its deletion began; and a write whose version no longer holds is dropped,
 * since an owner removed the mirror or pointed it elsewhere while the run was under way, and what the run learnt is of another remote.
 *
 * @param deps - The tenant, the closing marks and the collections.
 * @param id - The repository's id.
 * @param version - The version the run read, or `null` when it read none.
 * @param next - The state to store.
 * @returns `true` once written, `false` for a repository that is closing or a write that lost.
 *
 * @example Recording a run that failed
 * ```typescript
 * const { state, version } = await readMirrorState({ runtime, collections }, repository.id)
 * await writeMirrorState({ runtime, collections }, repository.id, version, { ...state, lastAttemptAt: runtime.now(), lastError: 'volume-full' })
 * ```
 */
export async function writeMirrorState(
  deps: MirrorStateDeps,
  id: string,
  version: number | null,
  next: MirrorStateDocument
): Promise<boolean> {
  // how: read again first, so that a deletion which took the repository's lock a moment ago has set its closing mark by the time it is asked for
  const stored = await deps.collections.mirrorState.get(deps.runtime.tenant, id)
  if ((stored?.version ?? null) !== version || deps.runtime.git.closing(id)) return false
  return (await deps.collections.mirrorState.put(deps.runtime.tenant, id, next as MirrorState, version)) !== null
}

/**
 * Starts a mirror's state over, when an owner points the mirror elsewhere: what was known of one remote says nothing of another. The
 * empty state is written over whatever is stored, so that a run still under way against the old remote, which writes against the version
 * it read, can no longer write what it learnt.
 *
 * @param deps - The tenant and the collections.
 * @param id - The repository's id.
 * @returns A promise that settles once the empty state is stored.
 *
 * @example Forgetting a remote an owner replaced
 * ```typescript
 * await resetMirrorState({ runtime, collections }, repository.id)
 * ```
 */
export async function resetMirrorState(deps: MirrorStateDeps, id: string): Promise<void> {
  const { mirrorState } = deps.collections
  for (;;) {
    const stored = await mirrorState.get(deps.runtime.tenant, id)
    // how: a write that lost to a run's own is tried again on what that run stored, and a run ends
    if ((await mirrorState.put(deps.runtime.tenant, id, EMPTY_MIRROR_STATE as MirrorState, stored?.version ?? null)) !== null) return
  }
}

/**
 * Removes a mirror's state, when an owner removes the mirror.
 *
 * @param deps - The tenant and the collections.
 * @param id - The repository's id.
 * @returns A promise that settles once the stored state, if any, was removed.
 *
 * @example Removing the state with the mirror
 * ```typescript
 * await forgetMirrorState({ runtime, collections }, repository.id)
 * ```
 */
export async function forgetMirrorState(deps: MirrorStateDeps, id: string): Promise<void> {
  const stored = await deps.collections.mirrorState.get(deps.runtime.tenant, id)
  if (stored !== null) await deps.collections.mirrorState.delete(deps.runtime.tenant, id, stored.version)
}
