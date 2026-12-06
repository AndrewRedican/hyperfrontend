import type { RuleScope, ServeHeaderRule } from './serve-types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { matchesEveryPath, scopeProblems } from './scope'

describe('matchesEveryPath', () => {
  it.each([[{}], [{ prefix: '' }], [{ prefix: '/' }], [{ suffix: '' }], [{ prefix: '/', suffix: '' }], [{ prefix: '', suffix: '' }]])(
    'reads %p as bounding nothing',
    (scope: RuleScope) => {
      expect(matchesEveryPath(scope)).toBe(true)
    }
  )

  it.each([
    [{ prefix: '/app/' }],
    [{ suffix: '.html' }],
    [{ prefix: '/', suffix: '.html' }],
    [{ prefix: '/app/', suffix: '' }],
    [{ prefix: '//' }],
    [{ suffix: '/' }],
  ])('reads %p as bounded', (scope: RuleScope) => {
    expect(matchesEveryPath(scope)).toBe(false)
  })

  it('reads a whole header rule by its bounds alone', () => {
    const rule: ServeHeaderRule = { prefix: '/', headers: { 'Cache-Control': 'no-cache' } }
    expect(matchesEveryPath(rule)).toBe(true)
  })
})

describe('scopeProblems', () => {
  it.each([[undefined], [null], [{}], [{ prefix: '/app/' }], [{ prefix: '/app/', suffix: '.html' }], [{ suffix: undefined }]])(
    'finds nothing wrong with %p',
    (scope) => {
      expect(scopeProblems(scope as RuleScope | undefined)).toEqual([])
    }
  )

  it('names each bound that is no string, in the order a rule lists them', () => {
    expect(scopeProblems({ suffix: 5, prefix: null } as unknown as RuleScope)).toEqual([
      'scope.prefix must be a string.',
      'scope.suffix must be a string.',
    ])
  })

  it('refuses a member that is no bound by its name, after the problems of the bounds', () => {
    expect(scopeProblems({ prefix: 5, sufix: '.html' } as unknown as RuleScope)).toEqual([
      'scope.prefix must be a string.',
      '"scope.sufix" is not an option.',
    ])
  })

  it.each([['/app/'], [7], [['/app/']]])('refuses the scope %p as no object', (scope) => {
    expect(scopeProblems(scope as unknown as RuleScope)).toEqual(['scope must be an object.'])
  })
})
