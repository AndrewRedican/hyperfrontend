import { describe, expect, it } from '@hyperfrontend/testing'
import { isTagName } from './ref-name'

// note: What `git check-ref-format refs/tags/<tag>` of Git 2.56 answered for each case, run on 2026-12-24.
describe('isTagName', () => {
  it.each(['v1.0.0', 'lib-forge@0.2.0', 'release/1.0', '@', 'a@b', '#tag', '%2e%2e/x', 'é', '-v1', 'x.y.lock.z', 'x/y.lockz'])(
    'takes %s, as Git does',
    (tag) => {
      expect(isTagName(tag)).toBe(true)
    }
  )

  it.each([
    '',
    'a..b',
    '.hidden',
    'dir/.hidden',
    'x.lock',
    'x.lock/y',
    'x/y.lock',
    'x.',
    '/x',
    'x/',
    'a//b',
    'a@{b',
    'a b',
    'a~b',
    'a^b',
    'a:b',
    'a?b',
    'a*b',
    'a[b',
    'a\\b',
    'x/.',
    'tab\there',
    'del\x7f',
  ])('refuses %j, as Git does', (tag) => {
    expect(isTagName(tag)).toBe(false)
  })

  it('takes a tag with a whole surrogate pair', () => {
    expect(isTagName('v1-\ud83d\ude80')).toBe(true)
  })

  it.each([
    ['a high surrogate at its end', 'v1\ud800'],
    ['a high surrogate before another character', 'v\ud800x'],
    ['two high surrogates', 'v\ud800\ud800'],
    ['a low surrogate alone', 'v\udc00'],
    ['a pair the wrong way round', 'v\udc00\ud800'],
  ])('refuses %s, which no address can carry', (_name, tag) => {
    expect(isTagName(tag)).toBe(false)
  })
})
