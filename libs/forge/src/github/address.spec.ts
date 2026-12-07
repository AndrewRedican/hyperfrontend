import type { ParsedRemote, RepositoryAddress } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { githubAddress } from './address'

const REMOTE: ParsedRemote = { protocol: 'https', hostname: 'github.com', port: null, path: 'acme/app' }

const REPOSITORY = githubAddress.repository(REMOTE, 'https://github.com') as RepositoryAddress

const ENTERPRISE = githubAddress.repository(
  { ...REMOTE, hostname: 'github.example.com' },
  'https://github.example.com'
) as RepositoryAddress

const BASE = 'https://github.com/acme/app'

const MAIN = { kind: 'branch', name: 'main' } as const

describe('githubAddress', () => {
  it('is registered as github, with one count for issues and change requests', () => {
    expect({ kind: githubAddress.kind, numbering: githubAddress.numbering, hostnames: githubAddress.hostnames }).toEqual({
      kind: 'github',
      numbering: 'shared',
      hostnames: ['github.com'],
    })
  })

  it.each([
    ['github.com', 'exact'],
    ['github.example.com', 'likely'],
    ['gist.github.com', 'likely'],
    ['gitlab.com', null],
  ])('claims %s as %s', (hostname, expected) => {
    expect(githubAddress.claims(hostname)).toBe(expected)
  })

  it('keeps the whole path of a remote as the repository', () => {
    expect(githubAddress.repository({ ...REMOTE, path: 'acme/app/tree/main/libs/core' }, 'https://github.com')).toEqual({
      host: { kind: 'github', origin: 'https://github.com', numbering: 'shared' },
      path: 'acme/app/tree/main/libs/core',
      base: 'https://github.com/acme/app/tree/main/libs/core',
    })
  })

  it.each([
    ['a comparison', 'https://github.com/acme/app/compare/v1.0.0...v1.1.0', BASE],
    ['a page of an Enterprise Server', 'https://github.example.com/acme/app/issues/7', 'https://github.example.com/acme/app'],
    ['a file served as bytes', 'https://raw.githubusercontent.com/acme/app/main/README.md', BASE],
  ])('reads the repository of %s from its first two segments', (_title, page, expected) => {
    expect(githubAddress.repositoryOfPage(new URL(page))?.base).toBe(expected)
  })

  it('reads no repository from a page with fewer than two segments', () => {
    expect(githubAddress.repositoryOfPage(new URL('https://github.com/acme'))).toBeNull()
  })
})

describe('the addresses of a repository on GitHub', () => {
  const addresses = githubAddress.addresses(REPOSITORY)

  it('keeps the repository it was asked for', () => {
    expect(addresses.repository).toBe(REPOSITORY)
  })

  it.each([
    ['clone', addresses.clone(), `${BASE}.git`],
    ['commit', addresses.commit('4f2a9c1'), `${BASE}/commit/4f2a9c1`],
    ['compare', addresses.compare({ kind: 'tag', name: 'v1.0.0' }, { kind: 'commit', id: '4f2a9c1' }), `${BASE}/compare/v1.0.0...4f2a9c1`],
    ['compare with the default branch', addresses.compare({ kind: 'default' }, MAIN), `${BASE}/compare/HEAD...main`],
    ['file', addresses.file({ revision: MAIN, path: 'docs/guide.md' }), `${BASE}/blob/main/docs/guide.md`],
    ['file on the default branch', addresses.file({ revision: { kind: 'default' }, path: 'LICENSE' }), `${BASE}/blob/HEAD/LICENSE`],
    ['file at a line', addresses.file({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: null } }), `${BASE}/blob/main/a.ts#L3`],
    ['file at a range', addresses.file({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: 9 } }), `${BASE}/blob/main/a.ts#L3-L9`],
    ['directory', addresses.directory({ revision: { kind: 'tag', name: 'v1.0.0' }, path: 'docs' }), `${BASE}/tree/v1.0.0/docs`],
    ['directory at the root', addresses.directory({ revision: MAIN, path: '' }), `${BASE}/tree/main`],
    [
      'raw',
      addresses.raw({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: 9 } }),
      'https://raw.githubusercontent.com/acme/app/main/a.ts',
    ],
    ['issue', addresses.issue('7'), `${BASE}/issues/7`],
    ['newIssue with nothing given', addresses.newIssue(), `${BASE}/issues/new/choose`],
    ['newIssue with an empty form', addresses.newIssue({}), `${BASE}/issues/new`],
    [
      'newIssue with every member',
      addresses.newIssue({
        title: 'Broken link',
        body: 'On the home page.',
        labels: ['docs', 'bug'],
        template: 'report.yml',
        fields: { 'page url': '/docs' },
      }),
      `${BASE}/issues/new?title=Broken%20link&body=On%20the%20home%20page.&labels=docs,bug&template=report.yml&page%20url=%2Fdocs`,
    ],
    ['changeRequest', addresses.changeRequest('42'), `${BASE}/pull/42`],
  ] as [string, string | null, string][])('writes %s', (_title, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('writes the bytes of a file below the repository on an Enterprise Server', () => {
    expect(githubAddress.addresses(ENTERPRISE).raw({ revision: MAIN, path: 'a.ts' })).toBe(
      'https://github.example.com/acme/app/raw/main/a.ts'
    )
  })

  it.each([
    ['a file', `${BASE}/blob/main/docs/guide.md#L3`, { kind: 'file', path: 'docs/guide.md' }],
    ['a directory', `${BASE}/tree/main/docs`, { kind: 'directory', path: 'docs' }],
    ['an issue', `${BASE}/issues/7`, null],
    ['a file of another repository', 'https://github.com/acme/other/blob/main/a.ts', null],
  ])('reads %s back', (_title, address, expected) => {
    expect(addresses.read(address)).toEqual(expected)
  })
})
