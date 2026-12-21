import type { RepositoryRecord } from '../registry/documents'
import type { Registry } from '../registry/registry'
import type { ForgeRuntime } from '../runtime'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { readMirrorState } from '../mirror/state'
import { parsedUrl } from '../text'

/** How a mirror stands: running as it should, never run, behind, failing, holding refs its remote disagrees on, or switched off with the instance's outbound work. */
export type MirrorStanding = 'steady' | 'waiting' | 'stale' | 'failing' | 'diverged' | 'paused'

/** Where a repository's content comes from, as far as a visitor is told: never a credential, a full address or what the remote's Git said. */
export interface Provenance {
  /** `native` for a repository hosted here, `pull` for a mirror of another host, `push` for one this instance pushes elsewhere. */
  readonly kind: 'native' | 'pull' | 'push'
  /** The other side's host, or `null` for a native repository or an address that names none. */
  readonly host: string | null
  /** How the mirror stands; `steady` for a native repository. */
  readonly standing: MirrorStanding
  /** When the mirror last ran without a failure, in milliseconds, or `null`. */
  readonly lastSuccessAt: number | null
}

/** What a repository's provenance is read through. */
export interface ProvenanceDeps {
  /** The running instance. */
  readonly runtime: Pick<ForgeRuntime, 'tenant' | 'git' | 'values' | 'now'>
  /** The registry. */
  readonly registry: Pick<Registry, 'collections'>
}

// note: How many of its turns a pull mirror may miss before it is called stale.
const MISSED_TURNS = 3

/**
 * Reads where a repository's content comes from and how fresh it is. A native repository costs no read; a mirror costs one of its state.
 * A pull mirror is stale once it has gone three of its turns without a success.
 *
 * @param deps - The running instance and the registry.
 * @param record - The repository's record.
 * @returns What a page says beside the repository's name.
 *
 * @example A mirror whose last pull failed
 * ```typescript
 * await provenanceOf({ runtime, registry }, record)
 * // => { kind: 'pull', host: 'github.com', standing: 'failing', lastSuccessAt: 1796774400000 }
 * ```
 */
export async function provenanceOf(deps: ProvenanceDeps, record: RepositoryRecord): Promise<Provenance> {
  const { runtime } = deps
  if (record.mirror === null) return freeze({ kind: 'native', host: null, standing: 'steady', lastSuccessAt: null })
  const { state } = await readMirrorState({ runtime, collections: deps.registry.collections }, record.id)
  const pull = record.mirror.direction === 'pull'
  const standing: MirrorStanding =
    runtime.values.outbound.FORGE_OUTBOUND === 'off'
      ? 'paused'
      : state.lastError !== null
        ? 'failing'
        : state.divergedCount > 0
          ? 'diverged'
          : state.lastSuccessAt === null
            ? 'waiting'
            : pull && runtime.now() - state.lastSuccessAt > MISSED_TURNS * runtime.values.time.FORGE_MIRROR_PULL_EVERY
              ? 'stale'
              : 'steady'
  return freeze({
    kind: record.mirror.direction,
    host: parsedUrl(record.mirror.url)?.host || null,
    standing,
    lastSuccessAt: state.lastSuccessAt,
  })
}
