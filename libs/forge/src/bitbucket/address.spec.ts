import type { ParsedRemote, RepositoryAddress } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { bitbucketAddress } from './address'

const REMOTE: ParsedRemote = { protocol: 'https', hostname: 'bitbucket.org', port: null, path: 'acme/app' }

const REPOSITORY = bitbucketAddress.repository(REMOTE, 'https://bitbucket.org') as RepositoryAddress

const BASE = 'https://bitbucket.org/acme/app'

const MAIN = { kind: 'branch', name: 'main' } as const

describe('bitbucketAddress', () => {
  it('is registered as bitbucket, with a count each for issues and change requests', () => {
    expect({ kind: bitbucketAddress.kind, numbering: bitbucketAddress.numbering, hostnames: bitbucketAddress.hostnames }).toEqual({
      kind: 'bitbucket',
      numbering: 'separate',
      hostnames: ['bitbucket.org'],
    })
  })

  it.each([
    ['bitbucket.org', 'exact'],
    ['bitbucket.example.com', 'likely'],
    ['github.com', null],
  ])('claims %s as %s', (hostname, expected) => {
    expect(bitbucketAddress.claims(hostname)).toBe(expected)
  })

  it('keeps the whole path of a remote as the repository', () => {
    expect(bitbucketAddress.repository({ ...REMOTE, path: 'scm/acme/app' }, 'https://bitbucket.example.com')).toEqual({
      host: { kind: 'bitbucket', origin: 'https://bitbucket.example.com', numbering: 'separate' },
      path: 'scm/acme/app',
      base: 'https://bitbucket.example.com/scm/acme/app',
    })
  })

  it('reads the repository of a page from its first two segments', () => {
    expect(bitbucketAddress.repositoryOfPage(new URL(`${BASE}/commits/4f2a9c1`))?.base).toBe(BASE)
  })
})

describe('the addresses of a repository on Bitbucket', () => {
  const addresses = bitbucketAddress.addresses(REPOSITORY)

  it.each([
    ['clone', addresses.clone(), `${BASE}.git`],
    ['commit', addresses.commit('4f2a9c1'), `${BASE}/commits/4f2a9c1`],
    [
      'compare, the newer side first',
      addresses.compare({ kind: 'tag', name: 'v1.0.0' }, { kind: 'commit', id: '4f2a9c1' }),
      `${BASE}/compare/4f2a9c1..v1.0.0`,
    ],
    ['file', addresses.file({ revision: MAIN, path: 'docs/guide.md' }), `${BASE}/src/main/docs/guide.md`],
    ['file on the default branch', addresses.file({ revision: { kind: 'default' }, path: 'LICENSE' }), `${BASE}/src/HEAD/LICENSE`],
    [
      'file without the lines it has no fragment for',
      addresses.file({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: 9 } }),
      `${BASE}/src/main/a.ts`,
    ],
    ['no directory', addresses.directory({ revision: MAIN, path: 'docs' }), null],
    ['no raw', addresses.raw({ revision: MAIN, path: 'a.ts' }), null],
    ['no issue', addresses.issue('7'), null],
    ['no newIssue', addresses.newIssue(), null],
    ['no changeRequest', addresses.changeRequest('42'), null],
  ] as [string, string | null, string | null][])('writes %s', (_title, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it('reads no address back', () => {
    expect(addresses.read(`${BASE}/src/main/docs/guide.md`)).toBeNull()
  })
})
