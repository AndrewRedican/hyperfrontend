import type { IdentityContext, Principal } from '@hyperfrontend/server/identity'
import type { IssuerSettings, RepositorySettings } from '../settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS, TENANT } from '../__test-utils__/run'
import { callerReference, claimMapper } from './claims'

/** The issuer of the specs' settings. */
const ISSUER = SETTINGS.issuers[0] as IssuerSettings

/** What a mapping is never handed by these specs: the request's context, which the mapping does not read. */
const CONTEXT = {} as IdentityContext

/** The claims of the job that publishes. */
const PUBLISH_CLAIMS = {
  iat: 1796601600,
  exp: 1796601900,
  repository_id: '42',
  ref: 'refs/heads/main',
  workflow: 'acme/app/ci.yml',
  environment: 'artifact-host',
}

/**
 * Builds a caller as an identity step hands one over.
 *
 * @param kind - How it proved who it is.
 * @param subject - Its subject.
 * @returns The caller.
 */
function principalOf(kind: string, subject: string): Principal {
  return { issuer: 'https://issuer.test', subject, tenant: TENANT, roles: [], credential: { kind, id: 'one', scopes: null, via: null } }
}

describe('claimMapper', () => {
  const mapClaims = claimMapper(ISSUER)

  it('maps the job that publishes to its tenant, its reference and its role', () => {
    expect(mapClaims(PUBLISH_CLAIMS, CONTEXT)).toEqual({
      tenant: TENANT,
      subject: 'ci:42:publish',
      roles: ['releases:publish'],
      scopes: [],
    })
  })

  it('reads a repository id an issuer writes as a number', () => {
    expect(mapClaims({ ...PUBLISH_CLAIMS, repository_id: 42 }, CONTEXT)).toEqual(expect.objectContaining({ subject: 'ci:42:publish' }))
  })

  it('takes the first grant whose every pin holds', () => {
    expect(mapClaims({ ...PUBLISH_CLAIMS, workflow: 'acme/app/read.yml' }, CONTEXT)).toEqual(
      expect.objectContaining({ subject: 'ci:42:read', roles: ['releases:read'] })
    )
  })

  it('maps a repository of another tenant to that tenant', () => {
    expect(mapClaims({ ...PUBLISH_CLAIMS, repository_id: '43' }, CONTEXT)).toEqual(
      expect.objectContaining({ tenant: 'other', subject: 'ci:43:publish' })
    )
  })

  it('takes a token that lives exactly as long as the issuer allows', () => {
    expect(mapClaims({ ...PUBLISH_CLAIMS, exp: PUBLISH_CLAIMS.iat + 600 }, CONTEXT)).toEqual(
      expect.objectContaining({ subject: 'ci:42:publish' })
    )
  })

  it.each([
    ['a token without iat', { iat: undefined }],
    ['a token with a text iat', { iat: '1796601600' }],
    ['a token that lives longer than the issuer allows', { exp: PUBLISH_CLAIMS.iat + 601 }],
    ['a repository no settings name', { repository_id: '44' }],
    ['a token without the repository claim', { repository_id: undefined }],
    ['a ref the grant does not pin', { ref: 'refs/heads/feature' }],
    ['a job of no environment', { environment: undefined }],
    ['a pinned claim of another type', { environment: ['artifact-host'] }],
  ])('maps %s to nobody', (_name, claims) => {
    expect(mapClaims({ ...PUBLISH_CLAIMS, ...claims }, CONTEXT)).toBeNull()
  })

  it('holds a token to the lifetime its issuer sets', () => {
    const short = claimMapper({ ...ISSUER, maxTokenLifetimeMs: 60000 })
    expect(short({ ...PUBLISH_CLAIMS, exp: PUBLISH_CLAIMS.iat + 61 }, CONTEXT)).toBeNull()
  })

  it('holds a token to the repository and to a grant that pins the repository claim to another text', () => {
    const [repository] = ISSUER.repositories as [RepositorySettings]
    const grants = [{ name: 'publish', role: 'releases:publish', claims: { repository_id: '43' } }] as const
    const contradicting = claimMapper({ ...ISSUER, repositories: [{ ...repository, grants }] })
    expect(['42', '43'].map((id) => contradicting({ ...PUBLISH_CLAIMS, repository_id: id }, CONTEXT))).toEqual([null, null])
  })

  it('reads a repository listed twice as its first entry alone', () => {
    const [first, second] = ISSUER.repositories as [RepositorySettings, RepositorySettings]
    const repeating = claimMapper({ ...ISSUER, repositories: [first, { ...second, repositoryId: first.repositoryId }] })
    expect(repeating({ ...PUBLISH_CLAIMS, workflow: 'acme/app/other.yml' }, CONTEXT)).toBeNull()
  })
})

describe('callerReference', () => {
  it.each([
    ['a key', principalOf('key', 'local'), 'key:local'],
    ['a workload', principalOf('bearer', 'ci:42:publish'), 'ci:42:publish'],
  ])('names %s as the settings list it', (_name, principal, reference) => {
    expect(callerReference(principal)).toBe(reference)
  })
})
