import type { ParsedRemote, RepositoryAddress } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { forgejoAddress } from './address'

const REMOTE: ParsedRemote = { protocol: 'https', hostname: 'codeberg.org', port: null, path: 'acme/app' }

const REPOSITORY = forgejoAddress.repository(REMOTE, 'https://codeberg.org') as RepositoryAddress

const BASE = 'https://codeberg.org/acme/app'

const MAIN = { kind: 'branch', name: 'main' } as const

const TAG = { kind: 'tag', name: 'v1.0.0' } as const

const COMMIT = { kind: 'commit', id: '4f2a9c1' } as const

const DEFAULT = { kind: 'default' } as const

describe('forgejoAddress', () => {
  it('is registered as forgejo, with one count for issues and change requests', () => {
    expect({ kind: forgejoAddress.kind, numbering: forgejoAddress.numbering, hostnames: forgejoAddress.hostnames }).toEqual({
      kind: 'forgejo',
      numbering: 'shared',
      hostnames: ['codeberg.org'],
    })
  })

  it.each([
    ['codeberg.org', 'exact'],
    ['forgejo.example.com', 'likely'],
    ['gitea.example.com', 'likely'],
    ['pages.codeberg.example', 'likely'],
    ['code.example.com', null],
  ])('claims %s as %s', (hostname, expected) => {
    expect(forgejoAddress.claims(hostname)).toBe(expected)
  })

  it('reads the repository of a remote from its first two segments', () => {
    expect(forgejoAddress.repository({ ...REMOTE, path: 'acme/app/src/branch/main' }, 'https://codeberg.org')).toEqual({
      host: { kind: 'forgejo', origin: 'https://codeberg.org', numbering: 'shared' },
      path: 'acme/app',
      base: BASE,
    })
  })

  it('reads no repository from a remote of one segment', () => {
    expect(forgejoAddress.repository({ ...REMOTE, path: 'acme' }, 'https://codeberg.org')).toBeNull()
  })

  it('reads the repository of a page from its first two segments', () => {
    expect(forgejoAddress.repositoryOfPage(new URL(`${BASE}/pulls/42`))?.base).toBe(BASE)
  })
})

describe('the addresses of a repository on Forgejo', () => {
  const addresses = forgejoAddress.addresses(REPOSITORY)

  it.each([
    ['clone', addresses.clone(), `${BASE}.git`],
    ['commit', addresses.commit('4f2a9c1'), `${BASE}/commit/4f2a9c1`],
    ['compare', addresses.compare(TAG, COMMIT), `${BASE}/compare/v1.0.0...4f2a9c1`],
    ['no compare from the default branch', addresses.compare(DEFAULT, MAIN), null],
    ['no compare to the default branch', addresses.compare(MAIN, DEFAULT), null],
    ['file on a branch', addresses.file({ revision: MAIN, path: 'docs/guide.md' }), `${BASE}/src/branch/main/docs/guide.md`],
    ['file at a tag', addresses.file({ revision: TAG, path: 'a.ts' }), `${BASE}/src/tag/v1.0.0/a.ts`],
    ['file at a commit', addresses.file({ revision: COMMIT, path: 'a.ts' }), `${BASE}/src/commit/4f2a9c1/a.ts`],
    ['file at a range', addresses.file({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: 9 } }), `${BASE}/src/branch/main/a.ts#L3-L9`],
    ['no file on the default branch', addresses.file({ revision: DEFAULT, path: 'LICENSE' }), null],
    ['directory', addresses.directory({ revision: MAIN, path: 'docs' }), `${BASE}/src/branch/main/docs`],
    ['no directory on the default branch', addresses.directory({ revision: DEFAULT, path: 'docs' }), null],
    ['raw on a branch', addresses.raw({ revision: MAIN, path: 'a.ts' }), `${BASE}/raw/branch/main/a.ts`],
    ['raw at a tag', addresses.raw({ revision: TAG, path: 'a.ts' }), `${BASE}/raw/tag/v1.0.0/a.ts`],
    ['raw at a commit', addresses.raw({ revision: COMMIT, path: 'a.ts' }), `${BASE}/raw/commit/4f2a9c1/a.ts`],
    ['no raw on the default branch', addresses.raw({ revision: DEFAULT, path: 'a.ts' }), null],
    ['issue', addresses.issue('7'), `${BASE}/issues/7`],
    ['newIssue with nothing given', addresses.newIssue(), `${BASE}/issues/new`],
    [
      'newIssue without the labels and the fields its form cannot take',
      addresses.newIssue({ title: 'Broken link', body: 'Here.', labels: ['docs'], template: 'report.yaml', fields: { page: '/docs' } }),
      `${BASE}/issues/new?title=Broken%20link&body=Here.&template=report.yaml`,
    ],
    ['changeRequest', addresses.changeRequest('42'), `${BASE}/pulls/42`],
  ] as [string, string | null, string | null][])('writes %s', (_title, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('reads no address back, since a file and a directory share one route', () => {
    expect(addresses.read(`${BASE}/src/branch/main/docs/guide.md`)).toBeNull()
  })
})
