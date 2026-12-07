import type { RepositoryAddress } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { below, escapePath, lineFragment, ownerAndName, queryOf, readBlobOrTree, repositoryOn, revisionText, segmentsBelow } from './parts'

const SCHEME = { kind: 'example', numbering: 'shared' } as const

const REPOSITORY: RepositoryAddress = repositoryOn(SCHEME, 'https://code.example.com', 'team/app')

describe('escapePath', () => {
  it.each([
    ['a commit id', '4f2a9c1', '4f2a9c1'],
    ['a tag with a scope', '@acme/app@1.2.0', '@acme/app@1.2.0'],
    ['a branch with a slash', 'release/1.2.0', 'release/1.2.0'],
    ['a space', 'docs/getting started.md', 'docs/getting%20started.md'],
    ['a percent sign', '100%.md', '100%25.md'],
    ['a number sign', 'notes/c#.md', 'notes/c%23.md'],
    ['a question mark', 'what?.md', 'what%3F.md'],
    ['brackets', 'app/[slug]/page.tsx', 'app/%5Bslug%5D/page.tsx'],
    ['a letter outside ASCII', 'café.md', 'caf%C3%A9.md'],
  ])('writes %s', (_title, text, expected) => {
    expect(escapePath(text)).toBe(expected)
  })

  it('leaves text with a lone surrogate as it is, which has no encoding', () => {
    expect(escapePath('a\uD800b')).toBe('a\uD800b')
  })
})

describe('queryOf', () => {
  it('writes the pairs that have a value, in the order given', () => {
    expect(
      queryOf([
        ['title', 'Broken link'],
        ['body', undefined],
        ['labels', 'docs,bug'],
      ])
    ).toBe('?title=Broken%20link&labels=docs,bug')
  })

  it('writes a pair whose value is empty', () => {
    expect(queryOf([['title', '']])).toBe('?title=')
  })

  it('writes nothing when no pair has a value', () => {
    expect(queryOf([['title', undefined]])).toBe('')
  })
})

describe('lineFragment', () => {
  it.each([
    ['no lines', undefined, ''],
    ['one line', { from: 12, to: null }, '#L12'],
    ['a range', { from: 12, to: 20 }, '#L12-L20'],
  ])('writes %s', (_title, lines, expected) => {
    expect(lineFragment(lines, '-L')).toBe(expected)
  })
})

describe('revisionText', () => {
  it.each([
    ['the word of the default branch', { kind: 'default' } as const, 'HEAD'],
    ['the name of a branch', { kind: 'branch', name: 'main' } as const, 'main'],
    ['the name of a tag', { kind: 'tag', name: 'v1.2.0' } as const, 'v1.2.0'],
    ['the id of a commit', { kind: 'commit', id: '4f2a9c1' } as const, '4f2a9c1'],
    ['a name with a character an address cannot hold', { kind: 'branch', name: 'fix/#12' } as const, 'fix/%2312'],
  ])('writes %s', (_title, revision, expected) => {
    expect(revisionText(revision, 'HEAD')).toBe(expected)
  })
})

describe('below', () => {
  it('appends a path, percent-encoded', () => {
    expect(below('https://code.example.com/team/app/tree/main', 'docs/getting started')).toBe(
      'https://code.example.com/team/app/tree/main/docs/getting%20started'
    )
  })

  it('appends nothing for the root of the repository', () => {
    expect(below('https://code.example.com/team/app/tree/main', '')).toBe('https://code.example.com/team/app/tree/main')
  })
})

describe('repositoryOn', () => {
  it('describes the repository and its host, frozen', () => {
    expect({ repository: REPOSITORY, frozen: Object.isFrozen(REPOSITORY) && Object.isFrozen(REPOSITORY.host) }).toEqual({
      repository: {
        host: { kind: 'example', origin: 'https://code.example.com', numbering: 'shared' },
        path: 'team/app',
        base: 'https://code.example.com/team/app',
      },
      frozen: true,
    })
  })
})

describe('ownerAndName', () => {
  it.each([
    ['the path of a remote', 'team/app', 'team/app'],
    ['the path of a page', '/team/app/issues/7', 'team/app'],
    ['a path with the suffix of a remote', '/team/app.git', 'team/app'],
  ])('reads the first two segments of %s', (_title, pathname, expected) => {
    expect(ownerAndName(SCHEME, 'https://code.example.com', pathname)?.path).toBe(expected)
  })

  it.each([
    ['an empty path', '/'],
    ['one segment', '/team'],
  ])('answers null for %s', (_title, pathname) => {
    expect(ownerAndName(SCHEME, 'https://code.example.com', pathname)).toBeNull()
  })
})

describe('segmentsBelow', () => {
  it('reads the segments below the home page, percent-decoded', () => {
    expect(segmentsBelow(REPOSITORY, 'https://code.example.com/team/app/blob/main/docs/getting%20started.md?plain=1#L3')).toEqual([
      'blob',
      'main',
      'docs',
      'getting started.md',
    ])
  })

  it.each([
    ['text that is no address', 'docs/readme.md'],
    ['an address on another origin', 'http://code.example.com/team/app/blob/main/a.md'],
    ['an address of another repository', 'https://code.example.com/team/application/blob/main/a.md'],
    ['the home page itself', 'https://code.example.com/team/app'],
    ['an address with a broken escape', 'https://code.example.com/team/app/blob/main/100%.md'],
  ])('answers null for %s', (_title, address) => {
    expect(segmentsBelow(REPOSITORY, address)).toBeNull()
  })
})

describe('readBlobOrTree', () => {
  it.each([
    ['a file', ['blob', 'main', 'docs', 'a.md'], { kind: 'file', path: 'docs/a.md' }],
    ['a directory', ['tree', 'main', 'docs'], { kind: 'directory', path: 'docs' }],
    ['the root of the repository', ['tree', 'main'], { kind: 'directory', path: '' }],
  ])('reads %s', (_title, segments, expected) => {
    expect(readBlobOrTree(segments)).toEqual(expected)
  })

  it.each([
    ["an address that is not the repository's", null],
    ['no segments', []],
    ['another route', ['issues', '7']],
    ['a route without a revision', ['tree']],
    ["a file's route without a path", ['blob', 'main']],
  ])('answers null for %s', (_title, segments) => {
    expect(readBlobOrTree(segments)).toBeNull()
  })
})
