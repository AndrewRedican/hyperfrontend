import type { ParsedRemote, RepositoryAddress } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { azureDevOpsAddress } from './address'

const BASE = 'https://dev.azure.com/acme/shop/_git/app'

/**
 * Builds a remote on one of the service's hostnames.
 *
 * @param hostname - The hostname the remote names.
 * @param path - Everything after the host.
 * @returns The remote, taken apart.
 */
function remote(hostname: string, path: string): ParsedRemote {
  return { protocol: 'https', hostname, port: null, path }
}

const REPOSITORY = azureDevOpsAddress.repository(
  remote('dev.azure.com', 'acme/shop/_git/app'),
  'https://dev.azure.com'
) as RepositoryAddress

describe('azureDevOpsAddress', () => {
  it('is registered as azure-devops, with a count each for issues and change requests', () => {
    expect({ kind: azureDevOpsAddress.kind, numbering: azureDevOpsAddress.numbering, hostnames: azureDevOpsAddress.hostnames }).toEqual({
      kind: 'azure-devops',
      numbering: 'separate',
      hostnames: ['dev.azure.com', 'visualstudio.com'],
    })
  })

  it.each([
    ['dev.azure.com', 'exact'],
    ['visualstudio.com', 'exact'],
    ['acme.visualstudio.com', 'likely'],
    ['ssh.dev.azure.com', 'likely'],
    ['github.com', null],
  ])('claims %s as %s', (hostname, expected) => {
    expect(azureDevOpsAddress.claims(hostname)).toBe(expected)
  })

  it('describes a repository on the one origin, whatever origin the remote was read at', () => {
    expect(azureDevOpsAddress.repository(remote('acme.visualstudio.com', 'shop/_git/app'), 'https://acme.visualstudio.com')).toEqual({
      host: { kind: 'azure-devops', origin: 'https://dev.azure.com', numbering: 'separate' },
      path: 'acme/shop/_git/app',
      base: BASE,
    })
  })

  it.each([
    ['the one origin', 'dev.azure.com', 'acme/shop/_git/app', BASE],
    ['the one origin, with a page below the repository', 'dev.azure.com', 'acme/shop/_git/app/commit/4f2a9c1', BASE],
    ['a remote over SSH', 'ssh.dev.azure.com', 'v3/acme/shop/app', BASE],
    ["an organisation's own hostname", 'acme.visualstudio.com', 'shop/_git/app', BASE],
    [
      "an organisation's own hostname, with a collection before the project",
      'acme.visualstudio.com',
      'all/shop/_git/app',
      'https://dev.azure.com/acme/all/shop/_git/app',
    ],
  ])('reads the repository of a remote on %s', (_title, hostname, path, expected) => {
    expect(azureDevOpsAddress.repository(remote(hostname, path), `https://${hostname}`)?.base).toBe(expected)
  })

  it.each([
    ['a path shorter than a repository on the one origin', 'dev.azure.com', 'acme/shop/app'],
    ['a path without the marker on the one origin', 'dev.azure.com', 'acme/shop/code/app'],
    ['a marker with nothing after it on the one origin', 'dev.azure.com', 'acme/shop/more/_git'],
    ['a marker too early on the one origin', 'dev.azure.com', 'acme/_git/app/more'],
    ['an empty organisation on the one origin', 'dev.azure.com', '/shop/_git/app'],
    ['an empty project on the one origin', 'dev.azure.com', 'acme//_git/app'],
    ['a remote over SSH with an empty organisation', 'ssh.dev.azure.com', 'v3//shop/app'],
    ['a remote over SSH with an empty project', 'ssh.dev.azure.com', 'v3/acme//app'],
    ['a remote over SSH with an empty repository', 'ssh.dev.azure.com', 'v3/acme/shop/'],
    ["a path without the marker on an organisation's hostname", 'acme.visualstudio.com', 'shop/app'],
    ["a marker that comes first on an organisation's hostname", 'acme.visualstudio.com', '_git/app'],
    ["a marker with nothing after it on an organisation's hostname", 'acme.visualstudio.com', 'shop/_git'],
    ["an empty project on an organisation's hostname", 'acme.visualstudio.com', '/_git/app'],
    ['the bare hostname that names no organisation', 'visualstudio.com', 'shop/_git/app/more'],
  ])('reads no repository from %s', (_title, hostname, path) => {
    expect(azureDevOpsAddress.repository(remote(hostname, path), `https://${hostname}`)).toBeNull()
  })

  it.each([
    ['a page on the one origin', `${BASE}/commit/4f2a9c1`],
    ["a page on an organisation's own hostname", 'https://acme.visualstudio.com/shop/_git/app/pullrequest/42'],
  ])('reads the repository of %s', (_title, page) => {
    expect(azureDevOpsAddress.repositoryOfPage(new URL(page))?.base).toBe(BASE)
  })

  it('reads no repository from a page that names none', () => {
    expect(azureDevOpsAddress.repositoryOfPage(new URL('https://dev.azure.com/acme/shop'))).toBeNull()
  })
})

describe('the addresses of a repository on Azure DevOps', () => {
  const addresses = azureDevOpsAddress.addresses(REPOSITORY)

  it.each([
    ['clone, which is the home address', addresses.clone(), BASE],
    [
      'compare, each side with the letters of its kind and the newer side first',
      addresses.compare({ kind: 'tag', name: 'v1.0.0' }, { kind: 'branch', name: 'main' }),
      `${BASE}/compare?version=GBmain&compareVersion=GTv1.0.0`,
    ],
    [
      'compare between commits',
      addresses.compare({ kind: 'commit', id: '1a2b3c4' }, { kind: 'commit', id: '4f2a9c1' }),
      `${BASE}/compare?version=GC4f2a9c1&compareVersion=GC1a2b3c4`,
    ],
    [
      'compare with a name percent-encoded for a query',
      addresses.compare({ kind: 'tag', name: 'app@1.0.0' }, { kind: 'tag', name: 'release/1.1.0' }),
      `${BASE}/compare?version=GTrelease%2F1.1.0&compareVersion=GTapp%401.0.0`,
    ],
    ['no compare from the default branch', addresses.compare({ kind: 'default' }, { kind: 'branch', name: 'main' }), null],
    ['no compare to the default branch', addresses.compare({ kind: 'branch', name: 'main' }, { kind: 'default' }), null],
    ['no commit', addresses.commit('4f2a9c1'), null],
    ['no file', addresses.file({ revision: { kind: 'default' }, path: 'LICENSE' }), null],
    ['no directory', addresses.directory({ revision: { kind: 'default' }, path: 'docs' }), null],
    ['no raw', addresses.raw({ revision: { kind: 'default' }, path: 'a.ts' }), null],
    ['no issue', addresses.issue('7'), null],
    ['no newIssue', addresses.newIssue(), null],
    ['no changeRequest', addresses.changeRequest('42'), null],
  ] as [string, string | null, string | null][])('writes %s', (_title, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('reads no address back', () => {
    expect(addresses.read(`${BASE}?path=/README.md`)).toBeNull()
  })
})
