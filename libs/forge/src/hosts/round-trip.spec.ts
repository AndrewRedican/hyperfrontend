import type { RepositoryAddress, Revision, WebAddresses } from '../address/types'
import type { DeclaredHosts, KnownHost } from './registry'
import { describe, expect, it } from '@hyperfrontend/testing'
import { KNOWN_HOSTS } from './registry'
import { addressesOf, repositoryAt, repositoryOfPage } from './resolve'

// note: A Forge instance claims no hostname, so the one under test is declared.
const DECLARED: DeclaredHosts = { 'forge.example.com': { kind: 'forge' } }

// note: One remote per known host, with the home address its repository has.
const REMOTES: Readonly<Record<KnownHost, readonly [remote: string, base: string]>> = {
  github: ['git@github.com:acme/app.git', 'https://github.com/acme/app'],
  gitlab: ['https://gitlab.com/group/team/app.git', 'https://gitlab.com/group/team/app'],
  bitbucket: ['git@bitbucket.org:acme/app.git', 'https://bitbucket.org/acme/app'],
  'azure-devops': ['git@ssh.dev.azure.com:v3/acme/shop/app', 'https://dev.azure.com/acme/shop/_git/app'],
  forgejo: ['https://codeberg.org/acme/app.git', 'https://codeberg.org/acme/app'],
  forge: ['ssh://git@forge.example.com:2222/acme/app.git', 'https://forge.example.com/acme/app'],
}

const TAG: Revision = { kind: 'tag', name: 'v1.2.0' }

const COMMIT: Revision = { kind: 'commit', id: '4f2a9c1' }

const REVISIONS: readonly Revision[] = [{ kind: 'branch', name: 'main' }, TAG, COMMIT, { kind: 'default' }]

const PATHS: readonly string[] = ['README.md', 'docs/guides/first steps.md', 'apps/site/[slug]/page.tsx']

// note: Every kind of page a repository's addresses write, each written once with arguments every host can take.
const PAGES: Readonly<Record<string, (addresses: WebAddresses) => string | null>> = {
  commit: (addresses) => addresses.commit('4f2a9c1'),
  compare: (addresses) => addresses.compare(TAG, COMMIT),
  file: (addresses) => addresses.file({ revision: TAG, path: 'docs/guide.md', lines: { from: 3, to: 9 } }),
  directory: (addresses) => addresses.directory({ revision: TAG, path: 'docs' }),
  raw: (addresses) => addresses.raw({ revision: TAG, path: 'docs/guide.md' }),
  issue: (addresses) => addresses.issue('7'),
  newIssue: (addresses) => addresses.newIssue({ title: 'Broken link' }),
  changeRequest: (addresses) => addresses.changeRequest('42'),
}

/**
 * Reads the repository of one known host from its remote.
 *
 * @param host - The host under test.
 * @returns The repository its remote names.
 */
function repositoryOn(host: KnownHost): RepositoryAddress {
  const repository = repositoryAt(REMOTES[host][0], DECLARED)
  if (repository === null) {
    throw new Error(`The remote of ${host} names no repository.`)
  }
  return repository
}

// note: Every page some host writes, as host, kind of address and the address itself.
const WRITTEN: readonly (readonly [KnownHost, string, string])[] = KNOWN_HOSTS.flatMap((host) =>
  Object.entries(PAGES).flatMap(([kind, write]) => {
    const address = write(addressesOf(repositoryOn(host)))
    return address === null ? [] : [[host, kind, address] as const]
  })
)

// note: Every file and directory target a host that reads addresses back can be asked for.
const TARGETS = (['github', 'gitlab', 'forge'] as const).flatMap((host) =>
  REVISIONS.flatMap((revision) => PATHS.map((path) => [host, revision.kind, path, revision] as const))
)

describe('a remote, read and written back', () => {
  it.each(KNOWN_HOSTS)('reads the remote of %s as the repository at its home address', (host) => {
    expect(repositoryOn(host)).toEqual(expect.objectContaining({ host: expect.objectContaining({ kind: host }), base: REMOTES[host][1] }))
  })

  it.each(KNOWN_HOSTS)('reads the clone address of %s back as the same repository', (host) => {
    const repository = repositoryOn(host)
    expect(repositoryAt(addressesOf(repository).clone() ?? '', DECLARED)).toEqual(repository)
  })

  it.each(KNOWN_HOSTS)('reads the home address of %s back as the same repository', (host) => {
    const repository = repositoryOn(host)
    expect(repositoryAt(repository.base, DECLARED)).toEqual(repository)
  })
})

describe('a page, written and read back', () => {
  it('covers every kind of page each host writes', () => {
    expect(Object.fromEntries(KNOWN_HOSTS.map((host) => [host, WRITTEN.filter(([of]) => of === host).map(([, kind]) => kind)]))).toEqual({
      github: ['commit', 'compare', 'file', 'directory', 'raw', 'issue', 'newIssue', 'changeRequest'],
      gitlab: ['commit', 'compare', 'file', 'directory', 'raw', 'issue', 'newIssue', 'changeRequest'],
      bitbucket: ['commit', 'compare', 'file'],
      'azure-devops': ['compare'],
      forgejo: ['commit', 'compare', 'file', 'directory', 'raw', 'issue', 'newIssue', 'changeRequest'],
      forge: ['commit', 'compare', 'file', 'directory', 'raw'],
    })
  })

  it.each(WRITTEN)('reads the repository of %s back from its %s address %s', (host, _kind, address) => {
    expect(repositoryOfPage(address, DECLARED)).toEqual(repositoryOn(host))
  })
})

describe('a file or a directory, written and read back', () => {
  it.each(TARGETS)('reads a file on %s at a %s revision back as %s', (host, _kind, path, revision) => {
    const addresses = addressesOf(repositoryOn(host))
    expect(addresses.read(addresses.file({ revision, path, lines: { from: 3, to: null } }) ?? '')).toEqual({ kind: 'file', path })
  })

  it.each(TARGETS)('reads a directory on %s at a %s revision back as %s', (host, _kind, path, revision) => {
    const addresses = addressesOf(repositoryOn(host))
    expect(addresses.read(addresses.directory({ revision, path }) ?? '')).toEqual({ kind: 'directory', path })
  })

  it.each(['github', 'gitlab', 'forge'] as const)('reads the root of a repository on %s back as an empty path', (host) => {
    const addresses = addressesOf(repositoryOn(host))
    expect(addresses.read(addresses.directory({ revision: TAG, path: '' }) ?? '')).toEqual({ kind: 'directory', path: '' })
  })

  it.each(['bitbucket', 'azure-devops', 'forgejo'] as const)('declines to read a file address of %s back', (host) => {
    const addresses = addressesOf(repositoryOn(host))
    expect(addresses.read(addresses.file({ revision: TAG, path: 'README.md' }) ?? `${addresses.repository.base}/README.md`)).toBeNull()
  })
})
