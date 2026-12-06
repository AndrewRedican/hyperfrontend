import { describe, expect, it } from '@hyperfrontend/testing'
import { versionProblem } from './rules'

describe('versionProblem', () => {
  it.each([
    ['1', 1],
    ['the largest integer a number holds exactly', 9007199254740991],
  ])('accepts %s', (_label, value) => {
    expect(versionProblem(value)).toBeNull()
  })

  it.each([
    ['an omitted version', undefined],
    ['null', null],
    ['0', 0],
    ['-1', -1],
    ['1.5', 1.5],
    ['NaN', Number.NaN],
    ['one over the largest integer a number holds exactly', 9007199254740992],
    ['a numeric string', '1'],
  ])('refuses %s', (_label, value) => {
    expect(versionProblem(value)).toBe('store-argument-invalid')
  })
})
