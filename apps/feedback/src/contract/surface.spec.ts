import { describe, expect, it } from '@hyperfrontend/testing'
import { isSurface } from './surface'

const SECTIONS = ['/', '/docs', '/demos']

describe('isSurface', () => {
  it.each(['/', '/docs', '/docs/libraries/server', '/demos/koi-pond', '/docs/libraries/server/store/sqlite'])('takes %j', (surface) => {
    expect(isSurface(surface, SECTIONS)).toBe(true)
  })

  it.each([
    ['a trailing slash', '/docs/'],
    ['no leading slash', 'docs'],
    ['an upper-case letter', '/Docs'],
    ['a query', '/docs?x=1'],
    ['a fragment', '/docs#top'],
    ['an empty segment', '/docs//server'],
    ['a segment of dots', '/docs/..'],
    ['a path outside every section', '/admin'],
    ['a section name as a prefix of another word', '/docsx'],
    ['a path below the home page alone', '/anything'],
    ['thirteen segments', `/docs${'/a'.repeat(12)}`],
    ['a segment of 65 characters', `/docs/${'a'.repeat(65)}`],
    ['the empty text', ''],
    ['a number', 7],
    ['nothing', undefined],
  ])('refuses %s', (_case, surface) => {
    expect(isSurface(surface, SECTIONS)).toBe(false)
  })

  it('refuses a surface longer than 256 characters', () => {
    expect(isSurface(`/docs${`/${'a'.repeat(63)}`.repeat(4)}`, SECTIONS)).toBe(false)
  })
})
