import type { IdentityContext } from '@hyperfrontend/server/identity'
import type { IssuerSettings, RepositorySettings } from '../settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import { mainClaims, SETTINGS } from '../__test-utils__/run-statistics'
import { claimMapper, tokenIssuers } from './claims'

/** The issuer of the specs' settings. */
const ISSUER = SETTINGS.issuers[0] as IssuerSettings

/** What the verifier hands a mapping beside the claims, which this mapping does not read. */
const CONTEXT = {} as IdentityContext

/**
 * The claims of a token of the main run's job, issued now and good for five minutes.
 *
 * @param claims - Claims laid over the job's own.
 * @returns The claims, with their times.
 */
function issued(claims: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return { iat: 1000, exp: 1300, ...mainClaims(claims) }
}

describe('claimMapper', () => {
  it('maps the main run of the repository to the role its grant gives', () => {
    expect(claimMapper(ISSUER)(issued(), CONTEXT)).toEqual({
      tenant: 'statistics',
      subject: 'ci:42:main',
      roles: ['sizes:write'],
      scopes: [],
    })
  })

  it('reads a repository id the issuer writes as a number', () => {
    expect((claimMapper(ISSUER)(issued({ repository_id: 42 }), CONTEXT) as { subject: string } | null)?.subject).toBe('ci:42:main')
  })

  it.each([
    ['another repository', { repository_id: '43' }],
    ['another ref', { ref: 'refs/heads/other' }],
    ['a ref that only starts as the pinned one does', { ref: 'refs/heads/main-2' }],
    ['another definition', { job_workflow_ref: 'acme/app/.github/workflows/ci-pr.yml@refs/heads/main' }],
    ['no ref at all', { ref: undefined }],
    ['no issue time', { iat: 'now' }],
    ['a life longer than ten minutes', { iat: 1000, exp: 1601 }],
  ])('maps a token of %s to nobody', (_case, claims) => {
    expect(claimMapper(ISSUER)({ ...issued(), ...claims }, CONTEXT)).toBeNull()
  })

  it('reads a repository listed twice as its first entry alone', () => {
    const [repository] = ISSUER.repositories as [RepositorySettings]
    const repeating = claimMapper({ ...ISSUER, repositories: [{ ...repository, grants: [] }, repository] })
    expect(repeating(issued(), CONTEXT)).toBeNull()
  })
})

describe('tokenIssuers', () => {
  it('hands the kernel each issuer with its audience and key set', () => {
    expect(tokenIssuers([ISSUER]).map(({ issuer, audience, jwksUri }) => ({ issuer, audience, jwksUri }))).toEqual([
      { issuer: 'https://issuer.test', audience: 'statistics', jwksUri: 'https://issuer.test/keys' },
    ])
  })
})
