import type { CompleteSet } from './retention'
import { describe, expect, it } from '@hyperfrontend/testing'
import { INCOMPLETE_MS, setsToDrop } from './retention'
import { nextSetId } from './set'

const DAY = 86400000
const NOW = Date.UTC(2027, 5, 15, 12)

/**
 * Builds a complete set written at a time under a right clock.
 *
 * @param startedAt - When its turn started.
 * @returns A set whose id and manifest name that time.
 */
function setAt(startedAt: number): CompleteSet {
  return { set: nextSetId(startedAt, null), startedAt }
}

/**
 * Builds one set a day at 02:00 UTC, for a number of days up to 2027-06-15.
 *
 * @param days - How many days.
 * @returns The sets, oldest first.
 */
function daily(days: number): CompleteSet[] {
  return Array.from({ length: days }, (_, index) => setAt(Date.UTC(2027, 5, 15, 2) - (days - 1 - index) * DAY))
}

describe('setsToDrop', () => {
  it('drops nothing of a store that holds nothing', () => {
    expect(setsToDrop([], [], { backupDays: 30, backupMonths: 12 }, NOW)).toEqual({ complete: [], incomplete: [] })
  })

  it('keeps the newest set of each kept day and drops the day’s earlier ones', () => {
    const early = setAt(Date.UTC(2027, 5, 15, 2))
    const late = setAt(Date.UTC(2027, 5, 15, 9))
    expect(setsToDrop([late, early], [], { backupDays: 1, backupMonths: 0 }, NOW).complete).toEqual([early.set])
  })

  it('keeps a set for each of the newest days and no day before them', () => {
    const sets = daily(40)
    expect(setsToDrop(sets, [], { backupDays: 30, backupMonths: 0 }, NOW).complete).toEqual(sets.slice(0, 10).map((entry) => entry.set))
  })

  it('keeps the oldest set of each kept month beside the daily ones', () => {
    const sets = daily(400)
    const dropped = new Set(setsToDrop(sets, [], { backupDays: 30, backupMonths: 12 }, NOW).complete)
    expect(
      sets
        .filter((entry) => !dropped.has(entry.set))
        .slice(0, 12)
        .map((entry) => entry.set.slice(0, 8))
    ).toEqual([
      '20260701',
      '20260801',
      '20260901',
      '20261001',
      '20261101',
      '20261201',
      '20270101',
      '20270201',
      '20270301',
      '20270401',
      '20270501',
      '20270517',
    ])
  })

  it('keeps thirty daily and twelve monthly sets of a year and more of days, one of them both', () => {
    const sets = daily(400)
    expect(sets.length - setsToDrop(sets, [], { backupDays: 30, backupMonths: 12 }, NOW).complete.length).toBe(41)
  })

  it('keeps the newest set whatever the limits', () => {
    const sets = daily(3)
    expect(setsToDrop(sets, [], { backupDays: 1, backupMonths: 0 }, NOW).complete).toEqual([sets[0]?.set, sets[1]?.set])
  })

  it('reads a set’s day from its manifest and not from its id', () => {
    const ahead = { set: nextSetId(Date.UTC(2028, 5, 14, 2), null), startedAt: Date.UTC(2027, 5, 14, 2) }
    const after = { set: nextSetId(0, ahead.set), startedAt: Date.UTC(2027, 5, 14, 9) }
    const next = { set: nextSetId(0, after.set), startedAt: Date.UTC(2027, 5, 15, 2) }
    expect(setsToDrop([ahead, after, next], [], { backupDays: 2, backupMonths: 0 }, NOW).complete).toEqual([ahead.set])
  })

  it('drops an incomplete set whose marker the store wrote more than 48 h ago', () => {
    expect(
      setsToDrop(
        [],
        [
          { set: '20270613020000000', modifiedAt: NOW - INCOMPLETE_MS - 1 },
          { set: '20270614020000000', modifiedAt: NOW - INCOMPLETE_MS },
        ],
        { backupDays: 30, backupMonths: 12 },
        NOW
      ).incomplete
    ).toEqual(['20270613020000000'])
  })

  it('reads an incomplete set’s age from the store and not from its id', () => {
    expect(
      setsToDrop([], [{ set: '20280613020000000', modifiedAt: NOW - INCOMPLETE_MS - 1 }], { backupDays: 30, backupMonths: 12 }, NOW)
        .incomplete
    ).toEqual(['20280613020000000'])
  })
})
