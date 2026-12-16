import type { LineQuery, LineTrim } from './line-store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { LATEST_MS, lineAppendProblem, lineQueryProblem, lineTrimProblem } from './line-store'

const INVALID = 'store-argument-invalid'

describe('lineAppendProblem', () => {
  it.each([
    ['a writer that is no text', 7, []],
    ['an empty writer', '', []],
    ['a writer with a space', 'the gateway', []],
    ['lines that are no list', 'gateway', { at: 1, line: 'a' }],
    ['more lines than one append takes', 'gateway', Array.from({ length: 10001 }, () => ({ at: 1, line: 'a' }))],
    ['an entry that is nothing', 'gateway', [null]],
    ['a hole in the list', 'gateway', [undefined]],
    ['a line that is no text', 'gateway', [{ at: 1, line: 7 }]],
    ['a time that is missing', 'gateway', [{ line: 'a' }]],
    ['a time with a fraction', 'gateway', [{ at: 1.5, line: 'a' }]],
    ['a time before the epoch', 'gateway', [{ at: -1, line: 'a' }]],
    ['a time no date holds', 'gateway', [{ at: LATEST_MS + 1, line: 'a' }]],
  ])('refuses %s', (_name, source, lines) => {
    expect(lineAppendProblem(source, lines)).toBe(INVALID)
  })

  it('refuses a line past the longest', () => {
    expect(lineAppendProblem('gateway', [{ at: 1, line: 'a'.repeat(262145) }])).toBe('store-value-too-large')
  })

  it('accepts the longest line at the latest time', () => {
    expect(lineAppendProblem('gateway', [{ at: LATEST_MS, line: 'a'.repeat(262144) }])).toBeNull()
  })
})

describe('lineQueryProblem', () => {
  it.each([
    ['no limit', {}],
    ['a limit of nothing', { limit: 0 }],
    ['a limit past the most', { limit: 10001 }],
    ['a since that is no number', { limit: 1, since: '1' }],
    ['an until before the epoch', { limit: 1, until: -1 }],
    ['a writer outside its rule', { limit: 1, source: 'a b' }],
    ['a text that is none', { limit: 1, contains: 7 }],
    ['a text past the longest', { limit: 1, contains: 'a'.repeat(1025) }],
    ['a filter under a mistyped name', { limit: 1, sources: 'gateway' }],
  ] as [string, Record<string, unknown>][])('refuses %s', (_name, query) => {
    expect(lineQueryProblem(query as unknown as LineQuery)).toBe(INVALID)
  })

  it('accepts every condition at its bound', () => {
    expect(lineQueryProblem({ since: 0, until: LATEST_MS, source: 'gateway', contains: 'a'.repeat(1024), limit: 10000 })).toBeNull()
  })
})

describe('lineTrimProblem', () => {
  it.each([
    ['no age', { most: 1, share: 1 }],
    ['no count', { olderThan: 1, share: 1 }],
    ['no share', { olderThan: 1, most: 1 }],
    ['a member a trim does not know', { olderThan: 1, most: 1, share: 1, source: 'gateway' }],
  ] as [string, Record<string, unknown>][])('refuses %s', (_name, trim) => {
    expect(lineTrimProblem(trim as unknown as LineTrim)).toBe(INVALID)
  })
})
