import type { JsonValue } from '@hyperfrontend/server'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { bumpCounter, registryCollections } from './documents'

const ID = 'a'.repeat(32)
const RECORD = {
  schema: 1,
  id: ID,
  namespace: 'acme',
  name: 'widgets',
  visibility: 'public',
  defaultBranch: 'main',
  description: null,
  pushLimitBytes: 1073741824,
  allowForcePush: false,
  mirror: { direction: 'push', url: 'https://github.com/acme/widgets.git', credential: null },
  createdAt: 0,
  createdBy: 'command',
  sizeBytes: null,
  sizeMeasuredAt: null,
}

describe('the registry collections', () => {
  it.each([
    ['repositories', 'repositories', RECORD],
    ['refs', 'refs', { schema: 1, refs: { 'refs/heads/main': 'b'.repeat(40) }, overflow: false, count: null, recordedAt: 0 }],
    ['refs past the bound', 'refs', { schema: 1, refs: null, overflow: true, count: 10001, recordedAt: 0 }],
    [
      'tokens',
      'tokens',
      { schema: 1, id: ID, profile: ID, issuer: 'i', subject: 's', name: 'n', scopes: ['admin'], createdAt: 0, expiresAt: 1 },
    ],
    ['hooks', 'hooks', { schema: 1, url: 'https://x.example', events: ['push'], secret: 'ci', createdAt: 0 }],
    ['mirror-state', 'mirrorState', { schema: 1, lastError: null }],
  ] as [string, string, JsonValue][])('keeps a document of %s', async (_name, collection, value) => {
    const collections = registryCollections(memoryMetadataStore()) as unknown as Record<
      string,
      { put: (tenant: string, id: string, value: JsonValue, version: null) => Promise<unknown> }
    >
    expect(await collections[collection]?.put('forge', 'x', value, null)).not.toBeNull()
  })

  it.each([
    ['a repository of another visibility', 'repositories', { ...RECORD, visibility: 'internal' }],
    [
      'a repository with a mirror of another direction',
      'repositories',
      { ...RECORD, mirror: { direction: 'both', url: 'x', credential: null } },
    ],
    ['a repository with a member too many', 'repositories', { ...RECORD, extra: 1 }],
    ['a repository with a negative size', 'repositories', { ...RECORD, sizeBytes: -1 }],
    ['refs that are not text', 'refs', { schema: 1, refs: { main: 1 }, overflow: false, count: null, recordedAt: 0 }],
    ['refs that are a list', 'refs', { schema: 1, refs: [], overflow: false, count: null, recordedAt: 0 }],
    ['a collaborator of another access', 'collaborators', { schema: 1, access: 'admin', addedAt: 0 }],
    [
      'a token with scopes that are not a list',
      'tokens',
      { schema: 1, id: ID, profile: ID, issuer: 'i', subject: 's', name: 'n', scopes: 'admin', createdAt: 0, expiresAt: 1 },
    ],
    ['a mirror state of another schema', 'mirrorState', { schema: 2 }],
    ['a mirror state that is a list', 'mirrorState', []],
    ['a profile that is null', 'profiles', null],
  ] as [string, string, JsonValue][])('refuses %s', async (_name, collection, value) => {
    const collections = registryCollections(memoryMetadataStore()) as unknown as Record<
      string,
      { put: (tenant: string, id: string, value: JsonValue, version: null) => Promise<unknown> }
    >
    await expect(collections[collection]?.put('forge', 'x', value, null) as Promise<unknown>).rejects.toThrow()
  })
})

describe('bumpCounter', () => {
  it('raises a counter and refuses a rise past its limit', async () => {
    const { counters } = registryCollections(memoryMetadataStore())
    await counters.put('forge', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: ID }, null)
    expect([
      await bumpCounter(counters, 'forge', 'repositories', 1, 1),
      await bumpCounter(counters, 'forge', 'repositories', 1, 1),
      (await counters.get('forge', 'instance'))?.value.repositories,
    ]).toEqual([true, false, 1])
  })

  it('never lowers a counter below zero', async () => {
    const { counters } = registryCollections(memoryMetadataStore())
    await counters.put('forge', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: ID }, null)
    await bumpCounter(counters, 'forge', 'profiles', -1, null)
    expect((await counters.get('forge', 'instance'))?.value.profiles).toBe(0)
  })

  it('answers 503 busy without the document', async () => {
    const { counters } = registryCollections(memoryMetadataStore())
    await expect(bumpCounter(counters, 'forge', 'profiles', 1, null)).rejects.toThrow('busy')
  })

  it('tries 8 times against a document that keeps changing, then answers 503 busy', async () => {
    const { counters } = registryCollections(memoryMetadataStore())
    await counters.put('forge', 'instance', { schema: 1, repositories: 0, profiles: 0, instance: ID }, null)
    let reads = 0
    const racing = {
      ...counters,
      put: async () => null,
      get: async (...args: Parameters<typeof counters.get>) => ((reads += 1), counters.get(...args)),
    }
    const refused = await bumpCounter(racing, 'forge', 'profiles', 1, null).catch((error: Error) => error.message)
    expect({ refused, reads }).toEqual({ refused: 'busy', reads: 8 })
  })
})
