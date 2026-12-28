import type { DailySeries } from './series'
import { describe, expect, it } from 'vitest'
import { concentration, overtakes, rank, rankHistory, rankValue } from './ranking'

const early: DailySeries = { name: 'early', start: 0, counts: [5, 5, 5, 5, 5, 5] }
const late: DailySeries = { name: 'late', start: 2, counts: [1, 20, 20, 20] }

describe('rank', () => {
  it('puts the largest figure first', () => {
    expect(
      rank([
        ['a', 3],
        ['b', 9],
      ]).map((standing) => standing.name)
    ).toEqual(['b', 'a'])
  })

  it('numbers places from one', () => {
    expect(
      rank([
        ['a', 3],
        ['b', 9],
      ]).map((standing) => standing.rank)
    ).toEqual([1, 2])
  })

  it('orders equal figures by name', () => {
    expect(
      rank([
        ['b', 3],
        ['a', 3],
      ]).map((standing) => standing.name)
    ).toEqual(['a', 'b'])
  })
})

describe('rankValue', () => {
  it('counts from the first day for the total', () => {
    expect(rankValue(early, 3, 'total', 2)).toBe(20)
  })

  it('counts only the window for the recent figure', () => {
    expect(rankValue(early, 3, 'recent', 2)).toBe(10)
  })
})

describe('rankHistory', () => {
  it('leaves a package out before it exists', () => {
    expect(rankHistory([early, late], [1], 'total', 2)[0].standings.map((standing) => standing.name)).toEqual(['early'])
  })

  it('enters a new package below the ones ahead of it', () => {
    expect(rankHistory([early, late], [2], 'total', 2)[0].standings.map((standing) => standing.name)).toEqual(['early', 'late'])
  })

  it('ranks by the running total', () => {
    expect(rankHistory([early, late], [5], 'total', 2)[0].standings[0]).toEqual({ name: 'late', rank: 1, value: 61 })
  })

  it('ranks by the recent window', () => {
    expect(rankHistory([early, late], [3], 'recent', 2)[0].standings[0].name).toBe('late')
  })

  it('ranks a package that stopped being observed by its last observed figure', () => {
    expect(rankHistory([{ name: 'stale', start: 0, counts: [9, 9] }], [5], 'recent', 2)[0].standings[0].value).toBe(18)
  })
})

describe('overtakes', () => {
  const history = rankHistory([early, late], [1, 2, 3, 4, 5], 'total', 2)

  it('dates an overtake to the first sample that shows it', () => {
    expect(overtakes(history)).toEqual([{ day: 3, by: 'late', of: 'early' }])
  })

  it('counts no overtake for a package entering the ranking', () => {
    expect(overtakes(history.slice(0, 2))).toEqual([])
  })
})

describe('concentration', () => {
  it('states the share of the three largest', () => {
    expect(
      concentration(
        rank([
          ['a', 50],
          ['b', 30],
          ['c', 10],
          ['d', 10],
        ])
      ).topThree
    ).toBe(0.9)
  })

  it('counts how many packages reach half the total', () => {
    expect(
      concentration(
        rank([
          ['a', 30],
          ['b', 30],
          ['c', 20],
          ['d', 20],
        ])
      ).half
    ).toBe(2)
  })

  it('is empty for a total of zero', () => {
    expect(concentration(rank([['a', 0]]))).toEqual({ total: 0, topThree: 0, half: 0 })
  })
})
