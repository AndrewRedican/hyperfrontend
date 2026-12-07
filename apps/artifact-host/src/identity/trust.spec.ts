import type { Principal } from '@hyperfrontend/server/identity'
import type { NameSettings } from '../settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS, TENANT } from '../__test-utils__/run'
import { createTrust } from './trust'

/** The trust of the specs' settings. */
const TRUST = createTrust(SETTINGS)

/** The private name of the specs' tenant. */
const SECRET = TRUST.name(TENANT, 'secret') as NameSettings

/**
 * Builds a caller as an identity step hands one over.
 *
 * @param kind - How it proved who it is.
 * @param subject - Its subject.
 * @param tenant - The tenant it acts in.
 * @returns The caller.
 */
function principalOf(kind: string, subject: string, tenant: string = TENANT): Principal {
  return { issuer: 'https://issuer.test', subject, tenant, roles: [], credential: { kind, id: 'one', scopes: null, via: null } }
}

describe('createTrust', () => {
  it('gives the verifier one issuer for each of the settings', () => {
    expect(TRUST.issuers.map(({ issuer, audience, jwksUri }) => ({ issuer, audience, jwksUri }))).toEqual([
      { issuer: 'https://issuer.test', audience: 'artifact-host', jwksUri: 'https://issuer.test/keys' },
    ])
  })

  it.each([
    ['a tenant of the settings', TRUST.tenant('other')?.quotaBytes, 1048576],
    ['a tenant no settings name', TRUST.tenant('nowhere'), null],
    ['a name of a tenant', TRUST.name(TENANT, 'gauge')?.package, '@acme/gauge-shell'],
    ['a name its tenant does not hold', TRUST.name(TENANT, 'nothing'), null],
    ['a name of a tenant no settings name', TRUST.name('nowhere', 'clock'), null],
  ])('finds %s', (_name, found, expected) => {
    expect(found).toEqual(expected)
  })

  it.each([
    ['a listed key of its tenant', principalOf('key', 'local'), true],
    ['a workload of its tenant the name does not list', principalOf('bearer', 'ci:42:publish'), false],
    ['a listed key acting in another tenant', principalOf('key', 'local', 'other'), false],
    ['a key the name does not list', principalOf('key', 'reader'), false],
  ])('lets %s publish the private name as listed', (_name, principal, may) => {
    expect(TRUST.mayPublish(principal, TENANT, SECRET)).toBe(may)
  })

  it.each([
    ['nobody', null, false],
    ['a listed reader', principalOf('key', 'reader'), true],
    ['a listed workload reader', principalOf('bearer', 'ci:42:read'), true],
    ['a publisher', principalOf('key', 'local'), true],
    ['a listed reader acting in another tenant', principalOf('key', 'reader', 'other'), false],
    ['a reader of another name', principalOf('key', 'gauge'), false],
  ])('lets %s read a private release as listed', (_name, principal, may) => {
    expect(TRUST.mayRead(principal, TENANT, SECRET, 'private')).toBe(may)
  })

  it('lets nobody read a public release of a private name', () => {
    expect(TRUST.mayRead(null, TENANT, SECRET, 'public')).toBe(true)
  })

  it('holds a token to its issuer lifetime, ten minutes when the settings say nothing', () => {
    expect(TRUST.tokenLifetimeMs('https://issuer.test')).toBe(600000)
  })

  it('holds a token to the lifetime its issuer sets', () => {
    const trust = createTrust({ ...SETTINGS, issuers: SETTINGS.issuers.map((issuer) => ({ ...issuer, maxTokenLifetimeMs: 60000 })) })
    expect(trust.tokenLifetimeMs('https://issuer.test')).toBe(60000)
  })
})
