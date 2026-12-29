import type { DaySpan, FirstPartySource } from './model'
import { describe, expect, it } from 'vitest'
import { dayNumber } from '../download-analytics/calendar'
import { FIRST_PARTY_SOURCES } from './model'
import { everySourceFrom, RECURRING_SOURCES, recordsFrom, SOURCE_LABELS, SOURCE_RULES } from './sources'

const coverage: Record<FirstPartySource, readonly DaySpan[]> = {
  ci: [['2026-12-08', '2026-12-28']],
  railway: [
    ['2026-09-01', '2026-12-28'],
    ['2026-07-05', '2026-08-01'],
  ],
  size: [['2026-12-08', '2026-12-28']],
  local: [],
}

describe('SOURCE_LABELS', () => {
  it('names every source the ledger can hold', () => {
    expect(Object.keys(SOURCE_LABELS).sort()).toEqual([...FIRST_PARTY_SOURCES].sort())
  })
})

describe('SOURCE_RULES', () => {
  it('states a rule for every source the ledger can hold', () => {
    expect(Object.keys(SOURCE_RULES).sort()).toEqual([...FIRST_PARTY_SOURCES].sort())
  })
})

describe('RECURRING_SOURCES', () => {
  it('leaves out the one source that is read by hand', () => {
    expect(RECURRING_SOURCES).not.toContain('local')
  })
})

describe('recordsFrom', () => {
  it('is the first day of a single span', () => {
    expect(recordsFrom(coverage.ci)).toBe(dayNumber('2026-12-08'))
  })

  it('is the earliest first day whatever order the spans are held in', () => {
    expect(recordsFrom(coverage.railway)).toBe(dayNumber('2026-07-05'))
  })

  it('is null for a source with no records', () => {
    expect(recordsFrom(coverage.local)).toBeNull()
  })
})

describe('everySourceFrom', () => {
  it('is the day the last recurring source starts recording', () => {
    expect(everySourceFrom(coverage)).toBe(dayNumber('2026-12-08'))
  })

  it('is not held back by a source read by hand', () => {
    expect(everySourceFrom({ ...coverage, local: [['2026-12-20', '2026-12-28']] })).toBe(dayNumber('2026-12-08'))
  })

  it('is null while a recurring source has no records at all', () => {
    expect(everySourceFrom({ ...coverage, size: [] })).toBeNull()
  })
})
