import type { RepositoryAddress } from '../address/types'
import type { DeclaredHosts } from './registry'
import { describe, expect, it } from '@hyperfrontend/testing'
import { addressesOf, repositoryAt, repositoryOfPage } from './resolve'

const DECLARED: DeclaredHosts = {
  'code.example.com': { kind: 'forgejo', origin: 'http://code.example.com:3000' },
  'forge.example.com': { kind: 'forge' },
}

describe('repositoryAt', () => {
  it.each([
    ['https://github.com/acme/app.git', 'github', 'https://github.com/acme/app'],
    ['git@gitlab.com:group/team/app.git', 'gitlab', 'https://gitlab.com/group/team/app'],
    ['https://bitbucket.org/acme/app', 'bitbucket', 'https://bitbucket.org/acme/app'],
    ['git@ssh.dev.azure.com:v3/acme/shop/app', 'azure-devops', 'https://dev.azure.com/acme/shop/_git/app'],
    ['https://codeberg.org/acme/app.git', 'forgejo', 'https://codeberg.org/acme/app'],
    ['http://gitlab.example.com/group/app.git', 'gitlab', 'http://gitlab.example.com/group/app'],
  ])('reads %s as a repository on %s', (remote, kind, base) => {
    expect(repositoryAt(remote)).toEqual(expect.objectContaining({ host: expect.objectContaining({ kind }), base }))
  })

  it('keeps the port an HTTP remote names in the web origin', () => {
    expect(repositoryAt('https://gitlab.example.com:8443/group/app.git')?.base).toBe('https://gitlab.example.com:8443/group/app')
  })

  it("reads the port of an SSH remote as SSH's, and the web origin as https on the default port", () => {
    expect(repositoryAt('ssh://git@gitlab.example.com:2222/group/app.git')?.base).toBe('https://gitlab.example.com/group/app')
  })

  it.each([
    ['text that is no remote', 'not a remote'],
    ['a host nobody claims', 'https://code.example.com/acme/app.git'],
    ['a path the claimed scheme refuses', 'https://dev.azure.com/acme/shop'],
  ])('answers null for %s', (_title, remote) => {
    expect(repositoryAt(remote)).toBeNull()
  })

  it('reads a remote on a declared host by the declared kind, at the declared origin', () => {
    expect(repositoryAt('git@code.example.com:acme/app.git', DECLARED)).toEqual({
      host: { kind: 'forgejo', origin: 'http://code.example.com:3000', numbering: 'shared' },
      path: 'acme/app',
      base: 'http://code.example.com:3000/acme/app',
    })
  })

  it("reads a remote on a declared host without an origin at the remote's own", () => {
    expect(repositoryAt('http://forge.example.com:8080/acme/app.git', DECLARED)?.base).toBe('http://forge.example.com:8080/acme/app')
  })

  it('reads a remote by its name when the declared hosts do not hold its host', () => {
    expect(repositoryAt('https://github.com/acme/app.git', DECLARED)?.base).toBe('https://github.com/acme/app')
  })
})

describe('repositoryOfPage', () => {
  it.each([
    ['https://github.com/acme/app/compare/v1.0.0...v1.1.0', 'https://github.com/acme/app'],
    ['https://gitlab.com/group/team/app/-/commit/4f2a9c1', 'https://gitlab.com/group/team/app'],
    ['https://bitbucket.org/acme/app/commits/4f2a9c1', 'https://bitbucket.org/acme/app'],
    ['https://acme.visualstudio.com/shop/_git/app/commit/4f2a9c1', 'https://dev.azure.com/acme/shop/_git/app'],
    ['https://codeberg.org/acme/app/pulls/42', 'https://codeberg.org/acme/app'],
    ['http://github.example.com:8080/acme/app/issues/7', 'http://github.example.com:8080/acme/app'],
  ])('reads the repository of %s', (page, base) => {
    expect(repositoryOfPage(page)?.base).toBe(base)
  })

  it.each([
    ['text that is no address', 'CHANGELOG.md'],
    ['an address that is no page', 'ftp://github.com/acme/app'],
    ['a host nobody claims', 'https://code.example.com/acme/app/commit/4f2a9c1'],
    ['a page that names no repository', 'https://github.com/acme'],
  ])('answers null for %s', (_title, page) => {
    expect(repositoryOfPage(page)).toBeNull()
  })

  it("reads a page on a declared host by the declared kind, at the page's own origin", () => {
    expect(repositoryOfPage('https://forge.example.com/acme/app/commit/4f2a9c1', DECLARED)).toEqual({
      host: { kind: 'forge', origin: 'https://forge.example.com', numbering: 'none' },
      path: 'acme/app',
      base: 'https://forge.example.com/acme/app',
    })
  })
})

describe('addressesOf', () => {
  it("writes addresses by the scheme of the repository's host", () => {
    expect(addressesOf(repositoryAt('git@gitlab.com:group/app.git') as RepositoryAddress).changeRequest('42')).toBe(
      'https://gitlab.com/group/app/-/merge_requests/42'
    )
  })

  it.each(['custom', 'unknown', 'toString'])('answers null from every member for the kind %s, which is in no scheme', (kind) => {
    const repository: RepositoryAddress = {
      host: { kind, origin: 'https://code.example.com', numbering: 'none' },
      path: 'acme/app',
      base: 'https://code.example.com/acme/app',
    }
    const addresses = addressesOf(repository)
    const revision = { kind: 'default' } as const
    expect({
      repository: addresses.repository,
      answers: [
        addresses.clone(),
        addresses.commit('4f2a9c1'),
        addresses.compare(revision, revision),
        addresses.file({ revision, path: 'a.ts' }),
        addresses.directory({ revision, path: 'docs' }),
        addresses.raw({ revision, path: 'a.ts' }),
        addresses.issue('7'),
        addresses.newIssue(),
        addresses.changeRequest('42'),
        addresses.read(`${repository.base}/blob/main/a.ts`),
      ],
    }).toEqual({ repository, answers: [null, null, null, null, null, null, null, null, null, null] })
  })
})
