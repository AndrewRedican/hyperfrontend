import type { PackageJson } from '../../models'
import { describe, expect, it } from '@hyperfrontend/testing'
import { constructLicenseUrl } from './license-url'

// note: What `constructLicenseUrl` answered for each spelling of a repository before the address model wrote its links; no link may move.
const PINNED: readonly (readonly [PackageJson['repository'], string | null])[] = [
  ['https://github.com/x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
  ['git+https://github.com/x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
  ['git://github.com/x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
  ['git@github.com:x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
  ['ssh://git@github.com/x/y.git', 'https://github.com/x/y/blob/HEAD/LICENSE'],
  ['http://github.com/x/y', 'http://github.com/x/y/blob/HEAD/LICENSE'],
  ['https://github.com/x/y/tree/main/packages/z', 'https://github.com/x/y/tree/main/packages/z/blob/HEAD/LICENSE'],
  ['https://gist.github.com/11081aaa281', 'https://gist.github.com/11081aaa281/blob/HEAD/LICENSE'],
  ['https://github.mycompany.com/team/project.git', 'https://github.mycompany.com/team/project/blob/HEAD/LICENSE'],
  [{ type: 'git', url: 'git+https://github.com/x/y.git' }, 'https://github.com/x/y/blob/HEAD/LICENSE'],
  ['https://gitlab.com/group/team/app.git', 'https://gitlab.com/group/team/app/-/blob/HEAD/LICENSE'],
  ['git@gitlab.com:group/team/app.git', 'https://gitlab.com/group/team/app/-/blob/HEAD/LICENSE'],
  [
    { type: 'git', url: 'https://gitlab.example.com/a/b.git', directory: 'packages/z' },
    'https://gitlab.example.com/a/b/-/blob/HEAD/LICENSE',
  ],
  ['https://bitbucket.org/acme/app.git', 'https://bitbucket.org/acme/app/src/HEAD/LICENSE'],
  ['git@bitbucket.org:acme/app.git', 'https://bitbucket.org/acme/app/src/HEAD/LICENSE'],
  ['https://bitbucket.mycompany.com/team/repo', 'https://bitbucket.mycompany.com/team/repo/src/HEAD/LICENSE'],
  ['https://dev.azure.com/acme/shop/_git/app', null],
  ['https://acme.visualstudio.com/shop/_git/app', null],
  ['https://git.example.com/acme/app.git', null],
  ['https://codeberg.org/acme/app.git', null],
  ['https://forgejo.example.com/a/b', null],
  ['git+ssh://git@github.com/x/y.git', null],
  ['github:x/y', null],
  ['x/y', null],
  ['not a url', null],
  ['', null],
  [{ type: 'git', url: '' }, null],
]

// note: Every form of name the builder looks a licence file up by.
const FILE_NAMES: readonly string[] = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license', 'License.md', 'license.TXT']

describe('constructLicenseUrl', () => {
  it('returns null when the repository field is undefined', () => {
    expect(constructLicenseUrl(undefined, 'LICENSE')).toBeNull()
  })

  it('returns null when the repository field is an empty object', () => {
    expect(constructLicenseUrl({ type: 'git' } as never, 'LICENSE')).toBeNull()
  })

  it('extracts the URL from an object-form repository field', () => {
    expect(constructLicenseUrl({ type: 'git', url: 'https://github.com/x/y.git' }, 'LICENSE')).toBe(
      'https://github.com/x/y/blob/HEAD/LICENSE'
    )
  })

  it('uses a string-form repository field directly', () => {
    expect(constructLicenseUrl('https://gitlab.com/x/y.git', 'LICENSE')).toBe('https://gitlab.com/x/y/-/blob/HEAD/LICENSE')
  })

  it('builds a Bitbucket URL when the repository is hosted on bitbucket', () => {
    expect(constructLicenseUrl('https://bitbucket.org/x/y.git', 'LICENSE')).toBe('https://bitbucket.org/x/y/src/HEAD/LICENSE')
  })

  it('returns null when the URL cannot be parsed', () => {
    expect(constructLicenseUrl('::not a url::', 'LICENSE')).toBeNull()
  })

  it('returns null when the platform is recognized but unsupported (azure-devops)', () => {
    expect(constructLicenseUrl('https://dev.azure.com/org/proj/_git/repo', 'LICENSE')).toBeNull()
  })

  it('returns null when the platform is unknown', () => {
    expect(constructLicenseUrl('https://example.com/x/y.git', 'LICENSE')).toBeNull()
  })

  it.each(PINNED)('answers for the repository %j what it always answered: %j', (repository, expected) => {
    expect(constructLicenseUrl(repository, 'LICENSE')).toBe(expected)
  })

  it.each(FILE_NAMES)('writes the file name %s into the link as it is', (fileName) => {
    expect(constructLicenseUrl('https://github.com/x/y.git', fileName)).toBe(`https://github.com/x/y/blob/HEAD/${fileName}`)
  })

  it.each([
    ['https://gitlab.com/x/y.git', 'https://gitlab.com/x/y/-/blob/HEAD/License.md'],
    ['https://bitbucket.org/x/y.git', 'https://bitbucket.org/x/y/src/HEAD/License.md'],
  ])('writes a file name into the link of %s as it is', (repository, expected) => {
    expect(constructLicenseUrl(repository, 'License.md')).toBe(expected)
  })
})
