import type { ParsedRemote, RepositoryAddress } from '../address/types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { gitlabAddress } from './address'

const REMOTE: ParsedRemote = { protocol: 'https', hostname: 'gitlab.com', port: null, path: 'group/team/app' }

const REPOSITORY = gitlabAddress.repository(REMOTE, 'https://gitlab.com') as RepositoryAddress

const BASE = 'https://gitlab.com/group/team/app'

const MAIN = { kind: 'branch', name: 'main' } as const

describe('gitlabAddress', () => {
  it('is registered as gitlab, with a count each for issues and change requests', () => {
    expect({ kind: gitlabAddress.kind, numbering: gitlabAddress.numbering, hostnames: gitlabAddress.hostnames }).toEqual({
      kind: 'gitlab',
      numbering: 'separate',
      hostnames: ['gitlab.com'],
    })
  })

  it.each([
    ['gitlab.com', 'exact'],
    ['gitlab.example.com', 'likely'],
    ['github.com', null],
  ])('claims %s as %s', (hostname, expected) => {
    expect(gitlabAddress.claims(hostname)).toBe(expected)
  })

  it('keeps the whole path of a remote as the project, groups to any depth', () => {
    expect(REPOSITORY).toEqual({
      host: { kind: 'gitlab', origin: 'https://gitlab.com', numbering: 'separate' },
      path: 'group/team/app',
      base: BASE,
    })
  })

  it.each([
    ['a page of the project, from the path before its mark', `${BASE}/-/compare/v1.0.0...v1.1.0`, BASE],
    ['the home page, from its whole path', BASE, BASE],
  ])('reads the project of %s', (_title, page, expected) => {
    expect(gitlabAddress.repositoryOfPage(new URL(page))?.base).toBe(expected)
  })

  it.each([
    ['a page of the instance', 'https://gitlab.com/explore'],
    ['a page whose mark follows one segment', 'https://gitlab.com/group/-/packages'],
  ])('reads no project from %s', (_title, page) => {
    expect(gitlabAddress.repositoryOfPage(new URL(page))).toBeNull()
  })
})

describe('the addresses of a project on GitLab', () => {
  const addresses = gitlabAddress.addresses(REPOSITORY)

  it('keeps the repository it was asked for', () => {
    expect(addresses.repository).toBe(REPOSITORY)
  })

  it.each([
    ['clone', addresses.clone(), `${BASE}.git`],
    ['commit', addresses.commit('4f2a9c1'), `${BASE}/-/commit/4f2a9c1`],
    [
      'compare',
      addresses.compare({ kind: 'tag', name: 'v1.0.0' }, { kind: 'commit', id: '4f2a9c1' }),
      `${BASE}/-/compare/v1.0.0...4f2a9c1`,
    ],
    ['file', addresses.file({ revision: MAIN, path: 'docs/guide.md' }), `${BASE}/-/blob/main/docs/guide.md`],
    ['file on the default branch', addresses.file({ revision: { kind: 'default' }, path: 'LICENSE' }), `${BASE}/-/blob/HEAD/LICENSE`],
    ['file at a line', addresses.file({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: null } }), `${BASE}/-/blob/main/a.ts#L3`],
    ['file at a range', addresses.file({ revision: MAIN, path: 'a.ts', lines: { from: 3, to: 9 } }), `${BASE}/-/blob/main/a.ts#L3-9`],
    ['directory', addresses.directory({ revision: MAIN, path: 'docs' }), `${BASE}/-/tree/main/docs`],
    ['raw', addresses.raw({ revision: MAIN, path: 'a.ts' }), `${BASE}/-/raw/main/a.ts`],
    ['issue', addresses.issue('7'), `${BASE}/-/issues/7`],
    ['newIssue with nothing given', addresses.newIssue(), `${BASE}/-/issues/new`],
    [
      'newIssue without the labels and the fields its form cannot take',
      addresses.newIssue({
        title: 'Broken link',
        body: 'On the home page.',
        labels: ['docs'],
        template: 'Report',
        fields: { page: '/docs' },
      }),
      `${BASE}/-/issues/new?issue[title]=Broken%20link&issue[description]=On%20the%20home%20page.&issuable_template=Report`,
    ],
    ['changeRequest', addresses.changeRequest('42'), `${BASE}/-/merge_requests/42`],
  ] as [string, string | null, string][])('writes %s', (_title, actual, expected) => {
    expect(actual).toBe(expected)
  })

  it.each([
    ['a file', `${BASE}/-/blob/main/docs/guide.md`, { kind: 'file', path: 'docs/guide.md' }],
    ['a directory', `${BASE}/-/tree/main/docs`, { kind: 'directory', path: 'docs' }],
    ['a page without the mark', `${BASE}/blob/main/docs/guide.md`, null],
    ['a page of another project', 'https://gitlab.com/group/other/-/blob/main/a.ts', null],
  ])('reads %s back', (_title, address, expected) => {
    expect(addresses.read(address)).toEqual(expected)
  })
})
