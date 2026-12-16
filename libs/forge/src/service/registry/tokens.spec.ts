import type { BaseContext } from '@hyperfrontend/server'
import { memoryAuditLog, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { OWNED } from '../__test-utils__/owner'
import { registryCollections } from './documents'
import { profileIdOf } from './profiles'
import { createTokenService } from './tokens'

const CONTEXT = {} as BaseContext

/**
 * Builds a token service over memory stores.
 *
 * @returns The service, its collections and its audit log.
 */
function service() {
  const collections = registryCollections(memoryMetadataStore())
  const audit = memoryAuditLog()
  return {
    collections,
    audit,
    tokens: createTokenService({
      collections,
      tenant: 'forge',
      settings: OWNED,
      prefix: 'forge_',
      audit,
      now: () => 1000,
    }),
  }
}

const ALICE = { profile: profileIdOf('https://one.test', 'alice'), issuer: 'https://one.test', subject: 'alice' }

describe('createTokenService', () => {
  it('finds a token by its digest and nothing for another', async () => {
    const { tokens } = service()
    const issued = await tokens.issue(ALICE, 'ci', 'write', 1, null, 'command')
    const { createHash } = await import('node:crypto')
    const found = await tokens.registry.find(createHash('sha256').update(issued.token).digest('hex'), CONTEXT)
    expect({ found, unknown: await tokens.registry.find('0'.repeat(64), CONTEXT) }).toEqual({
      found: {
        id: issued.record.id,
        issuer: 'https://one.test',
        subject: 'alice',
        scopes: ['git:read', 'git:write'],
        expiresAt: 1000 + 86400000,
      },
      unknown: null,
    })
  })

  it.each([
    ['an owner without a profile', { issuer: 'https://one.test', subject: 'owner-1' }, { tenant: 'forge', roles: [] }],
    ['a person whose profile is gone', { issuer: 'https://one.test', subject: 'alice' }, null],
    ['a person of an issuer no longer listed', { issuer: 'https://gone.test', subject: 'owner-1' }, null],
  ])('resolves %s', async (_name, maker, owner) => {
    const { tokens } = service()
    expect(await tokens.registry.resolve({ id: 'x', scopes: null, expiresAt: null, ...maker }, CONTEXT)).toEqual(owner)
  })

  it('resolves a person who has a profile', async () => {
    const { tokens, collections } = service()
    await collections.profiles.put(
      'forge',
      ALICE.profile,
      { schema: 1, issuer: ALICE.issuer, subject: 'alice', name: null, email: null, firstSignInAt: 0, lastSignInAt: 0 },
      null
    )
    expect(
      await tokens.registry.resolve({ id: 'x', scopes: null, expiresAt: null, issuer: ALICE.issuer, subject: 'alice' }, CONTEXT)
    ).toEqual({ tenant: 'forge', roles: [] })
  })

  it("lists a person's live tokens over many pages", async () => {
    const { tokens } = service()
    for (let index = 0; index < 201; index++) await tokens.issue(ALICE, `t${index}`, 'read', 1, null, 'form')
    expect((await tokens.liveOf(ALICE.profile)).length).toBe(201)
  })

  it('finds a token of anyone by its id over many pages, and revokes it', async () => {
    const { tokens } = service()
    for (let index = 0; index < 200; index++)
      await tokens.issue({ ...ALICE, profile: '0'.repeat(32) }, `t${index}`, 'read', 1, null, 'form')
    const last = await tokens.issue({ ...ALICE, profile: 'f'.repeat(32) }, 'last', 'admin', 1, null, 'api')
    expect([await tokens.revoke(last.record.id, null, null, 'api'), await tokens.revoke(last.record.id, null, null, 'api')]).toEqual([
      true,
      false,
    ])
  })

  it('revokes an index entry whose token is already gone', async () => {
    const { tokens, collections } = service()
    const issued = await tokens.issue(ALICE, 'ci', 'read', 1, null, 'form')
    const owner = await collections.tokenOwners.get('forge', `${ALICE.profile}/${issued.record.id}`)
    const record = await collections.tokens.get('forge', owner?.value.digest as string)
    await collections.tokens.delete('forge', owner?.value.digest as string, record?.version as number)
    expect(await tokens.revoke(issued.record.id, ALICE.profile, null, 'form')).toBe(true)
  })

  it('audits whose token was made and whose was revoked, though nobody is named as the actor', async () => {
    const { tokens, audit } = service()
    const issued = await tokens.issue(ALICE, 'ci', 'read', 1, null, 'command')
    await tokens.revoke(issued.record.id, null, null, 'api')
    expect((await audit.read('forge')).data.map(({ action, actor, detail }) => [action, actor, detail['profile']])).toEqual([
      ['token.revoke', null, ALICE.profile],
      ['token.create', null, ALICE.profile],
    ])
  })
})
