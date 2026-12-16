import { describe, expect, it } from '@hyperfrontend/testing'
import { compilePattern } from './patterns'

describe('compilePattern', () => {
  it.each([
    ['refs/heads/main', 'refs/heads/main', { change: null }],
    ['refs/heads/main', 'refs/heads/main2', null],
    ['refs/heads/main', 'refs/heads/mai', null],
    ['refs/pull/{change}/merge', 'refs/pull/218/merge', { change: '218' }],
    ['refs/pull/{change}/merge', 'refs/pull/218/head', null],
    ['refs/pull/{change}/merge', 'refs/pull//merge', null],
    ['refs/pull/{change}/merge', 'refs/pull/2 18/merge', null],
    ['refs/pull/{change}/merge', `refs/pull/${'9'.repeat(64)}/merge`, { change: '9'.repeat(64) }],
    ['refs/pull/{change}/merge', `refs/pull/${'9'.repeat(65)}/merge`, null],
    ['*/ci-main.yml@refs/heads/main', 'acme/app/.github/workflows/ci-main.yml@refs/heads/main', { change: null }],
    ['*/ci-pr.yml@*', 'acme/app/.github/workflows/ci-pr.yml@refs/pull/218/merge', { change: null }],
    ['*', '', { change: null }],
    ['a.c', 'abc', null],
    ['{change}-{change}', 'one-two', { change: 'one' }],
    ['{change}.x', 'a.b.x', { change: 'a.b' }],
    ['*a*a*a*b', 'a'.repeat(40), null],
  ])('matches %s against %s', (pattern, claim, expected) => {
    expect(compilePattern(pattern)(claim)).toEqual(expected)
  })
})
