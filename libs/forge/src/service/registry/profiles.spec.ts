import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { registryCollections } from './documents'
import { collaborationsOf, profileIdOf } from './profiles'

const PROFILE = profileIdOf('https://one.test', 'alice')
const RECORD = {
  schema: 1,
  id: 'a'.repeat(32),
  namespace: 'acme',
  name: 'widgets',
  visibility: 'private',
  defaultBranch: 'main',
  description: null,
  pushLimitBytes: 1073741824,
  allowForcePush: false,
  mirror: null,
  createdAt: 0,
  createdBy: 'command',
  sizeBytes: null,
  sizeMeasuredAt: null,
} as const

describe('profileIdOf', () => {
  it('is 32 hexadecimal characters of the pair, and differs between issuers', () => {
    expect([/^[0-9a-f]{32}$/.test(PROFILE), PROFILE === profileIdOf('https://two.test', 'alice')]).toEqual([true, false])
  })
})

describe('collaborationsOf', () => {
  it('reads a confirmed entry and deletes every stray', async () => {
    const collections = registryCollections(memoryMetadataStore())
    await collections.repositories.put('forge', 'acme/widgets', RECORD, null)
    await collections.repositories.put('forge', 'acme/reused', { ...RECORD, id: 'c'.repeat(32), name: 'reused' }, null)
    await collections.collaborators.put('forge', `${'a'.repeat(32)}/${PROFILE}`, { schema: 1, access: 'write', addedAt: 0 }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'a'.repeat(32)}`, { schema: 1, access: 'write', path: 'acme/widgets' }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'b'.repeat(32)}`, { schema: 1, access: 'read', path: 'acme/reused' }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'d'.repeat(32)}`, { schema: 1, access: 'read', path: 'acme/gone' }, null)
    await collections.profileAccess.put('forge', `${PROFILE}/${'c'.repeat(32)}`, { schema: 1, access: 'read', path: 'acme/reused' }, null)
    const found = await collaborationsOf(collections, 'forge', PROFILE)
    const left = (await collections.profileAccess.list('forge')).data.map((entry) => entry.id)
    expect({ found: found.map((entry) => [entry.record.name, entry.access]), left }).toEqual({
      found: [['widgets', 'write']],
      left: [`${PROFILE}/${'a'.repeat(32)}`],
    })
  })
})
