import type { Principal } from '@hyperfrontend/server/identity'
import type { RepositoryRecord } from './documents'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { OWNED } from '../__test-utils__/owner'
import { accessOf, isOwner, meets, narrowedBy, requireOwner } from './access'
import { registryCollections } from './documents'
import { profileIdOf } from './profiles'

/**
 * Builds a principal of the specs' issuer.
 *
 * @param subject - The person.
 * @param issuer - Their issuer.
 * @returns The principal, signed in by a session.
 */
function principal(subject: string, issuer = 'https://one.test'): Principal {
  return { issuer, subject, tenant: 'forge', roles: [], credential: { kind: 'session', id: 's', scopes: null, via: null } }
}

const RECORD = { id: 'a'.repeat(32), visibility: 'private' } as RepositoryRecord

describe('accessOf', () => {
  const collections = registryCollections(memoryMetadataStore())

  it.each([
    ['an owner', principal('owner-1'), RECORD, 'owner'],
    ['nobody on a private repository', null, RECORD, 'none'],
    ['nobody on a public repository', null, { ...RECORD, visibility: 'public' }, 'read'],
    ['a stranger on a public repository', principal('stranger'), { ...RECORD, visibility: 'public' }, 'read'],
    ['an owner of an issuer no longer listed', principal('owner-1', 'https://gone.test'), RECORD, 'none'],
  ])('answers %s', async (_name, caller, record, level) => {
    expect(await accessOf(OWNED, collections, 'forge', caller, record as RepositoryRecord)).toBe(level)
  })

  it("answers a collaborator's forward entry", async () => {
    await collections.collaborators.put(
      'forge',
      `${RECORD.id}/${profileIdOf('https://one.test', 'alice')}`,
      { schema: 1, access: 'write', addedAt: 0 },
      null
    )
    expect(await accessOf(OWNED, collections, 'forge', principal('alice'), RECORD)).toBe('write')
  })
})

describe('the narrowing of a token', () => {
  it.each([
    ['owner', null, 'owner'],
    ['owner', ['git:read', 'git:write'], 'write'],
    ['owner', ['git:read'], 'read'],
    ['owner', ['admin'], 'none'],
    ['read', ['git:write'], 'read'],
  ] as const)('narrows %s by %j to %s', (level, scopes, narrowed) => {
    expect(narrowedBy(level, scopes)).toBe(narrowed)
  })

  it('compares a level with a need', () => {
    expect([meets('read', 'write'), meets('write', 'write'), meets('none', 'read')]).toEqual([false, true, false])
  })

  it('reads nobody as no owner', () => {
    expect(isOwner(OWNED, null)).toBe(false)
  })
})

describe('requireOwner', () => {
  it('passes an owner on and refuses anyone else 403 not-owner', async () => {
    const next = jest.fn(async () => ({ status: 200, headers: {}, body: null }))
    await requireOwner(OWNED)({} as never, { principal: principal('owner-1') } as never, next as never)
    expect([
      next.mock.calls.length,
      (() => {
        try {
          requireOwner(OWNED)({} as never, { principal: principal('alice') } as never, next as never)
          return null
        } catch (error) {
          return (error as { code: string }).code
        }
      })(),
    ]).toEqual([1, 'not-owner'])
  })
})
