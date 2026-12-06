import type { ParsedRemote, RepositoryAddress } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { forgeAddress } from './address'

const REMOTE: ParsedRemote = { protocol: 'ssh', hostname: 'forge.example.com', port: null, path: 'acme/app' }

const REPOSITORY = forgeAddress.repository(REMOTE, 'https://forge.example.com') as RepositoryAddress

const BASE = 'https://forge.example.com/acme/app'

const MAIN = { kind: 'branch', name: 'main' } as const

describe('forgeAddress', () => {
  it('is registered as forge, with no issues and no change requests to count, and no hostname of its own', () => {
    expect({ kind: forgeAddress.kind, numbering: forgeAddress.numbering, hostnames: forgeAddress.hostnames }).toEqual({
      kind: 'forge',
      numbering: 'none',
      hostnames: [],
    })
  })

  it('claims no hostname, not even one that carries its name', () => {
    expect(forgeAddress.claims('forge.example.com')).toBeNull()
  })

  it('reads the repository of a remote from its first two segments', () => {
    expect(REPOSITORY).toEqual({
      host: { kind: 'forge', origin: 'https://forge.example.com', numbering: 'none' },
      path: 'acme/app',
      base: BASE,
    })
  })

  it('reads no repository from a remote of one segment', () => {
    expect(forgeAddress.repository({ ...REMOTE, path: 'acme' }, 'https://forge.example.com')).toBeNull()
  })

  it('reads the repository of a page from its first two segments', () => {
    expect(forgeAddress.repositoryOfPage(new URL(`${BASE}/commit/4f2a9c1`))?.base).toBe(BASE)
  })
})

describe('the addresses of a repository on a Forge instance', () => {
  const addresses = forgeAddress.addresses(REPOSITORY)

  it.each([
    ['clone', addresses.clone(), `${BASE}.git`],
    ['commit', addresses.commit('4f2a9c1'), `${BASE}/commit/4f2a9c1`],
    ['compare', addresses.compare({ kind: 'tag', name: 'v1.0.0' }, { kind: 'commit', id: '4f2a9c1' }), `${BASE}/compare/v1.0.0...4f2a9c1`],
    ['file', addresses.file({ revision: MAIN, path: 'docs/guide.md' }), `${BASE}/blob/main/docs/guide.md`],
    ['file on the default branch', addresses.file({ revision: { kind: 'default' }, path: 'LICENSE' }), `${BASE}/blob/HEAD/LICENSE`],
    ['file at a range', addresses.file({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: 9 } }), `${BASE}/blob/main/a.ts#L3-L9`],
    ['directory', addresses.directory({ revision: MAIN, path: 'docs' }), `${BASE}/tree/main/docs`],
    ['raw', addresses.raw({ revision: MAIN, path: 'a.ts' }), `${BASE}/raw/main/a.ts`],
    ['no issue', addresses.issue('7'), null],
    ['no newIssue', addresses.newIssue(), null],
    ['no changeRequest', addresses.changeRequest('42'), null],
  ] as [string, string | null, string | null][])('writes %s', (_title, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it.each([
    ['a file', `${BASE}/blob/main/docs/guide.md`, { kind: 'file', path: 'docs/guide.md' }],
    ['a directory', `${BASE}/tree/main/docs`, { kind: 'directory', path: 'docs' }],
    ['a commit', `${BASE}/commit/4f2a9c1`, null],
  ])('reads %s back', (_title, address, expected) => {
    expect(addresses.read(address)).toEqual(expected)
  })
})
