import type { MirrorState } from '../registry/documents'
import type { MirrorStateDeps, MirrorStateDocument } from './state'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { registryCollections } from '../registry/documents'
import {
  EMPTY_MIRROR_STATE,
  forgetMirrorState,
  listed,
  LISTED_BYTES,
  MIRRORED_BYTES,
  mirroredFits,
  MOST_LISTED,
  MOST_MIRRORED,
  readMirrorState,
  resetMirrorState,
  writeMirrorState,
} from './state'

const ID = 'a'.repeat(32)
const ONE = '1'.repeat(40)
const RAN: MirrorStateDocument = {
  ...EMPTY_MIRROR_STATE,
  lastMirrored: { 'refs/heads/main': ONE },
  lastAttemptAt: 1000,
  lastSuccessAt: 1000,
}

/** What a spec reads and writes a state through, with the closing mark it switches. */
interface Built {
  /** What the functions are given. */
  readonly deps: MirrorStateDeps
  /** Whether the repository is closing. */
  closing: boolean
  /** How many of the next writes of a state lose, whatever their version. */
  losing: number
  /** Reads the stored state, or `null`. */
  stored(): Promise<unknown>
}

/**
 * Builds the collections in memory, with a closing mark and writes a spec can make lose.
 *
 * @returns The dependencies and what a spec switches.
 */
function build(): Built {
  const collections = registryCollections(memoryMetadataStore({ maxDocumentBytes: 4194304 }))
  const built: Built = {
    closing: false,
    losing: 0,
    deps: {
      runtime: { tenant: 'forge', git: { closing: () => built.closing } } as unknown as MirrorStateDeps['runtime'],
      collections: {
        mirrorState: {
          ...collections.mirrorState,
          put: (tenant, id, value, version) => {
            if (built.losing === 0) return collections.mirrorState.put(tenant, id, value, version)
            built.losing -= 1
            return Promise.resolve(null)
          },
        },
      },
    },
    stored: async () => (await collections.mirrorState.get('forge', ID))?.value ?? null,
  }
  return built
}

describe('the bounds of a mirror state', () => {
  it('keep ten thousand mirrored refs one by one', () => {
    expect(MOST_MIRRORED).toBe(10000)
  })

  it('keep 2,097,152 bytes of mirrored refs', () => {
    expect(MIRRORED_BYTES).toBe(2097152)
  })

  it('take a map of exactly the most refs', () => {
    expect(mirroredFits(Object.fromEntries(Array.from({ length: MOST_MIRRORED }, (_, index) => [`refs/heads/b${index}`, ONE])))).toBe(true)
  })

  it('refuse a map of one ref more', () => {
    expect(mirroredFits(Object.fromEntries(Array.from({ length: MOST_MIRRORED + 1 }, (_, index) => [`refs/heads/b${index}`, ONE])))).toBe(
      false
    )
  })

  it('refuse a map of fewer refs whose names pass the bytes', () => {
    const names = Array.from({ length: 600 }, (_, index) => [`refs/heads/${index}${'x'.repeat(4000)}`, ONE])
    expect(mirroredFits(Object.fromEntries(names))).toBe(false)
  })

  it('count the bytes of a name, not its characters', () => {
    const names = Array.from({ length: 600 }, (_, index) => [`refs/heads/${index}${'é'.repeat(2000)}`, ONE])
    expect(mirroredFits(Object.fromEntries(names))).toBe(false)
  })
})

describe('the refs a mirror state lists', () => {
  const names = Array.from({ length: 2 * MOST_LISTED }, (_, index) => `refs/heads/b${`${index}`.padStart(4, '0')}`)

  it('are the first thousand in order', () => {
    expect(listed(names, () => 0)).toEqual(names.slice(0, MOST_LISTED))
  })

  it('are all of them when they are few', () => {
    expect(listed(names.slice(0, 3), () => 0)).toEqual(names.slice(0, 3))
  })

  it('are cut where their names as JSON pass the bytes of a list', () => {
    const long = Array.from({ length: 200 }, (_, index) => `${index}`.padStart(4, '0') + 'x'.repeat(3994))
    expect(listed(long, () => 0).length).toBe(Math.floor(LISTED_BYTES / 4000))
  })

  it('count what a ref keeps beside its name', () => {
    const long = Array.from({ length: 200 }, (_, index) => `${index}`.padStart(4, '0') + 'x'.repeat(3994))
    expect(listed(long, () => 4000).length).toBe(Math.floor(LISTED_BYTES / 8000))
  })
})

describe('reading a mirror state', () => {
  it('answers the state of a mirror that has not run, at no version, when none is stored', async () => {
    expect(await readMirrorState(build().deps, ID)).toEqual({ state: EMPTY_MIRROR_STATE, version: null })
  })

  it('answers the stored state with its version', async () => {
    const { deps } = build()
    await writeMirrorState(deps, ID, null, RAN)
    expect(await readMirrorState(deps, ID)).toEqual({ state: RAN, version: 1 })
  })

  it('fills in what a stored state lacks', async () => {
    const { deps } = build()
    await deps.collections.mirrorState.put('forge', ID, { schema: 1, lastError: 'volume-full' } as MirrorState, null)
    expect((await readMirrorState(deps, ID)).state).toEqual({ ...EMPTY_MIRROR_STATE, lastError: 'volume-full' })
  })
})

describe('writing a mirror state', () => {
  it('stores the first state of a mirror', async () => {
    const built = build()
    await writeMirrorState(built.deps, ID, null, RAN)
    expect(await built.stored()).toEqual(RAN)
  })

  it('answers true once written', async () => {
    expect(await writeMirrorState(build().deps, ID, null, RAN)).toBe(true)
  })

  it('stores a later state over the version read', async () => {
    const built = build()
    await writeMirrorState(built.deps, ID, null, RAN)
    await writeMirrorState(built.deps, ID, 1, { ...RAN, lastError: 'repository-busy' })
    expect(await built.stored()).toEqual({ ...RAN, lastError: 'repository-busy' })
  })

  it('drops a write whose version no longer holds', async () => {
    const built = build()
    await writeMirrorState(built.deps, ID, null, RAN)
    const written = await writeMirrorState(built.deps, ID, null, { ...RAN, lastError: 'late' })
    expect({ written, stored: await built.stored() }).toEqual({ written: false, stored: RAN })
  })

  it('drops a write of a state that was removed meanwhile', async () => {
    const built = build()
    await writeMirrorState(built.deps, ID, null, RAN)
    await forgetMirrorState(built.deps, ID)
    const written = await writeMirrorState(built.deps, ID, 1, RAN)
    expect({ written, stored: await built.stored() }).toEqual({ written: false, stored: null })
  })

  it('writes nothing for a repository that is closing', async () => {
    const built = build()
    built.closing = true
    const written = await writeMirrorState(built.deps, ID, null, RAN)
    expect({ written, stored: await built.stored() }).toEqual({ written: false, stored: null })
  })

  it('answers false for a write that lost to another at the same moment', async () => {
    const built = build()
    built.losing = 1
    expect(await writeMirrorState(built.deps, ID, null, RAN)).toBe(false)
  })
})

describe('starting a mirror state over', () => {
  it('stores the state of a mirror that has not run where none was', async () => {
    const built = build()
    await resetMirrorState(built.deps, ID)
    expect(await built.stored()).toEqual(EMPTY_MIRROR_STATE)
  })

  it('stores it over what a run left', async () => {
    const built = build()
    await writeMirrorState(built.deps, ID, null, RAN)
    await resetMirrorState(built.deps, ID)
    expect(await built.stored()).toEqual(EMPTY_MIRROR_STATE)
  })

  it('moves the version on, so a run under way can no longer write', async () => {
    const built = build()
    await writeMirrorState(built.deps, ID, null, RAN)
    await resetMirrorState(built.deps, ID)
    expect(await writeMirrorState(built.deps, ID, 1, RAN)).toBe(false)
  })

  it('tries again when its write lost', async () => {
    const built = build()
    built.losing = 2
    await resetMirrorState(built.deps, ID)
    expect({ stored: await built.stored(), losing: built.losing }).toEqual({ stored: EMPTY_MIRROR_STATE, losing: 0 })
  })
})

describe('removing a mirror state', () => {
  it('removes what is stored', async () => {
    const built = build()
    await writeMirrorState(built.deps, ID, null, RAN)
    await forgetMirrorState(built.deps, ID)
    expect(await built.stored()).toBe(null)
  })

  it('does nothing where none is stored', async () => {
    const built = build()
    await forgetMirrorState(built.deps, ID)
    expect(await built.stored()).toBe(null)
  })
})
