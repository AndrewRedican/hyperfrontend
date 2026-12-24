import type { IdentityContext } from '@hyperfrontend/server/identity'
import type { GrantSettings, RepositorySettings } from '../settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMIT } from '../__test-utils__/documents'
import { SETTINGS, TENANT } from '../__test-utils__/run'
import { claimMapper, grantSubject } from './claims'

/** The issuer that numbers its tries, and the one that does not. */
const [NUMBERED, LOOSE] = SETTINGS.issuers as [(typeof SETTINGS.issuers)[number], (typeof SETTINGS.issuers)[number]]

/** What a mapping is never handed by these specs: the request's context, which the mapping does not read. */
const CONTEXT = {} as IdentityContext

/** The claims of a main run's job on the issuer that numbers its tries. */
const MAIN_CLAIMS = {
  iat: 1765000000,
  exp: 1765000300,
  repository_id: 42,
  run_id: '8127',
  run_attempt: '2',
  ref: 'refs/heads/main',
  workflow: 'acme/app/.github/workflows/ci-main.yml@refs/heads/main',
  sha: COMMIT,
}

/** The claims of a change run's job. */
const CHANGE_CLAIMS = { ...MAIN_CLAIMS, ref: 'refs/pull/218/merge', workflow: 'acme/app/.github/workflows/ci-pr.yml@refs/pull/218/merge' }

describe('grantSubject', () => {
  it('names the host, the repository and the grant', () => {
    expect(grantSubject('github', '1137650466', 'main')).toBe('github:1137650466:main')
  })
})

describe('claimMapper', () => {
  it('maps a main run to its tenant, its grant, its run and try, and its commit', () => {
    expect(claimMapper(NUMBERED)(MAIN_CLAIMS, CONTEXT)).toEqual({
      tenant: TENANT,
      subject: 'ci:42:main',
      roles: ['runs:main'],
      scopes: ['run:ci/8127:2', `commit:${COMMIT}`],
    })
  })

  it('maps a change run to the change request its ref names, and no commit', () => {
    expect(claimMapper(NUMBERED)(CHANGE_CLAIMS, CONTEXT)).toEqual({
      tenant: TENANT,
      subject: 'ci:42:change',
      roles: ['runs:change'],
      scopes: ['run:ci/8127:2', 'change:218'],
    })
  })

  it('maps a job of an issuer without a try claim to every try of its run', () => {
    const claims = { iat: 1765000000, exp: 1765000060, project_id: '42', pipeline_id: '77', ref: 'main', config: 'acme/app/.ci.yml' }
    expect(claimMapper(LOOSE)(claims, CONTEXT)).toEqual({
      tenant: TENANT,
      subject: 'loose:42:main',
      roles: ['runs:main'],
      scopes: ['run:loose/77:*'],
    })
  })

  it.each([
    ['has no iat', { iat: undefined }],
    ['lives longer than ten minutes', { exp: MAIN_CLAIMS.iat + 601 }],
    ['names another repository', { repository_id: 99 }],
    ['names no run', { run_id: undefined }],
    ['names a run outside its shape', { run_id: 'a run' }],
    ['names a try outside its shape', { run_attempt: '0' }],
    ['names no try', { run_attempt: undefined }],
    ['has a ref no grant matches', { ref: 'refs/heads/feature' }],
    ['has no ref', { ref: undefined }],
    ['has a definition no grant matches', { workflow: 'acme/app/.github/workflows/other.yml@refs/heads/main' }],
    ['has no definition', { workflow: undefined }],
    ['has no commit where its grant binds one', { sha: undefined }],
    ['has a commit outside its shape', { sha: 'main' }],
  ])('maps nobody for a token that %s', (_name, change) => {
    expect(claimMapper(NUMBERED)({ ...MAIN_CLAIMS, ...change }, CONTEXT)).toBeNull()
  })

  it('reads a repository listed twice as its first entry alone', () => {
    const [repository] = NUMBERED.repositories as [RepositorySettings]
    const [grant] = repository.grants as [GrantSettings]
    const wider = {
      ...repository,
      tenant: 'other',
      grants: [{ ...grant, refPattern: 'refs/heads/*', definitionPattern: '*.yml@*', commitClaim: null }],
    }
    const repeating = claimMapper({ ...NUMBERED, repositories: [repository, wider] })
    expect(repeating({ ...MAIN_CLAIMS, ref: 'refs/heads/feature' }, CONTEXT)).toBeNull()
  })

  it('maps nobody for a token that lives longer than its issuer allows', () => {
    const claims = { iat: 1765000000, exp: 1765000121, project_id: '42', pipeline_id: '77', ref: 'main', config: 'acme/app/.ci.yml' }
    expect(claimMapper(LOOSE)(claims, CONTEXT)).toBeNull()
  })
})
