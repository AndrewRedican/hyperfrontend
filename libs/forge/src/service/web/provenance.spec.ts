import type { MirrorStateDocument } from '../mirror/state'
import type { MirrorSetting, MirrorState, RepositoryRecord } from '../registry/documents'
import type { ProvenanceDeps } from './provenance'
import { isFrozen } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { EMPTY_MIRROR_STATE } from '../mirror/state'
import { registryCollections } from '../registry/documents'
import { provenanceOf } from './provenance'

const ID = 'a'.repeat(32)
const NOW = 1796774400000

// note: How often a pull mirror takes its turn in these specs, in milliseconds.
const EVERY = 60000

const PULL: MirrorSetting = { direction: 'pull', url: 'https://github.com/acme/widgets.git', credential: null }
const PUSH: MirrorSetting = { direction: 'push', url: 'https://gitlab.com/acme/widgets.git', credential: 'gitlab' }

/**
 * Builds a repository's record.
 *
 * @param mirror - Its mirror, or `null` for a repository hosted here.
 * @returns What the registry holds of the public repository `acme/widgets`.
 */
function record(mirror: MirrorSetting | null): RepositoryRecord {
  return {
    schema: 1,
    id: ID,
    namespace: 'acme',
    name: 'widgets',
    visibility: 'public',
    defaultBranch: 'main',
    description: null,
    pushLimitBytes: 1048576,
    allowForcePush: false,
    mirror,
    createdAt: 0,
    createdBy: 'command',
    sizeBytes: null,
    sizeMeasuredAt: null,
  }
}

/**
 * Builds what a provenance is read through, over a registry in memory that holds the state of the mirror.
 *
 * @param state - What the mirror's last runs left, or nothing for a mirror that has not run.
 * @param outbound - Whether the instance's outbound work is on.
 * @returns The running instance and the registry.
 */
async function deps(state?: Partial<MirrorStateDocument>, outbound: 'on' | 'off' = 'on'): Promise<ProvenanceDeps> {
  const collections = registryCollections(memoryMetadataStore({ maxDocumentBytes: 4194304 }))
  if (state !== undefined) await collections.mirrorState.put('forge', ID, { ...EMPTY_MIRROR_STATE, ...state } as MirrorState, null)
  return {
    runtime: {
      tenant: 'forge',
      now: () => NOW,
      values: { outbound: { FORGE_OUTBOUND: outbound }, time: { FORGE_MIRROR_PULL_EVERY: EVERY } },
    } as unknown as ProvenanceDeps['runtime'],
    registry: { collections },
  }
}

describe('provenanceOf', () => {
  it('says a repository without a mirror is hosted here', async () => {
    expect(await provenanceOf(await deps(), record(null))).toEqual({ kind: 'native', host: null, standing: 'steady', lastSuccessAt: null })
  })

  it('reads no state for a repository hosted here', async () => {
    const get = jest.fn()
    await provenanceOf(
      { ...(await deps()), registry: { collections: { mirrorState: { get } } } } as unknown as ProvenanceDeps,
      record(null)
    )
    expect(get).not.toHaveBeenCalled()
  })

  it('says a mirror that has not run is waiting, and names the host it pulls from', async () => {
    expect(await provenanceOf(await deps(), record(PULL))).toEqual({
      kind: 'pull',
      host: 'github.com',
      standing: 'waiting',
      lastSuccessAt: null,
    })
  })

  it('says a mirror whose last run failed is failing, with when it last ran well', async () => {
    expect(await provenanceOf(await deps({ lastError: 'git exit 128', lastSuccessAt: NOW - EVERY }), record(PULL))).toEqual({
      kind: 'pull',
      host: 'github.com',
      standing: 'failing',
      lastSuccessAt: NOW - EVERY,
    })
  })

  it('says a mirror that holds refs its remote disagrees on has diverged', async () => {
    expect(await provenanceOf(await deps({ divergedCount: 2, lastSuccessAt: NOW - EVERY }), record(PUSH))).toEqual({
      kind: 'push',
      host: 'gitlab.com',
      standing: 'diverged',
      lastSuccessAt: NOW - EVERY,
    })
  })

  it('says a mirror whose last run both failed and found refs that differ is failing', async () => {
    expect((await provenanceOf(await deps({ lastError: 'remote-refused', divergedCount: 2 }), record(PUSH))).standing).toBe('failing')
  })

  it('says a pull mirror that ran well within three of its turns is steady', async () => {
    expect((await provenanceOf(await deps({ lastSuccessAt: NOW - 3 * EVERY }), record(PULL))).standing).toBe('steady')
  })

  it('says a pull mirror that has gone more than three of its turns without a success is stale', async () => {
    expect((await provenanceOf(await deps({ lastSuccessAt: NOW - 3 * EVERY - 1 }), record(PULL))).standing).toBe('stale')
  })

  it('says a push mirror is steady however long ago it last had something to push', async () => {
    expect((await provenanceOf(await deps({ lastSuccessAt: NOW - 1000 * EVERY }), record(PUSH))).standing).toBe('steady')
  })

  it.each([
    ['one that has not run', {}],
    ['one whose last run failed', { lastError: 'git exit 128' }],
    ['one that ran well a moment ago', { lastSuccessAt: NOW }],
  ])('says a mirror is paused while the outbound work of the instance is off, even %s', async (_name, state) => {
    expect((await provenanceOf(await deps(state, 'off'), record(PULL))).standing).toBe('paused')
  })

  it('names the host with its port', async () => {
    expect((await provenanceOf(await deps(), record({ ...PULL, url: 'https://git.example:8443/acme/widgets.git' }))).host).toBe(
      'git.example:8443'
    )
  })

  it('tells nothing of an address but its host: no path, no user and no password', async () => {
    expect(
      await provenanceOf(await deps(), record({ ...PULL, url: 'https://deploy:s3cret@github.com/acme/private-name.git?token=t0ken' }))
    ).toEqual({
      kind: 'pull',
      host: 'github.com',
      standing: 'waiting',
      lastSuccessAt: null,
    })
  })

  it.each([
    ['an address that is none', 'acme/widgets'],
    ['an address without a host', 'file:///srv/git/widgets.git'],
  ])('names no host for %s', async (_name, url) => {
    expect((await provenanceOf(await deps(), record({ ...PULL, url }))).host).toBeNull()
  })

  it.each([
    ['a repository hosted here', null],
    ['a mirror', PULL],
  ])('answers what cannot be changed for %s', async (_name, mirror) => {
    expect(isFrozen(await provenanceOf(await deps(), record(mirror)))).toBe(true)
  })
})
