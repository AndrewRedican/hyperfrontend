import { describe, expect, it } from '@hyperfrontend/testing'
import { POLICY, TODAY } from './__test-utils__/samples'
import { releaseFindings, scheduleFindings } from './upstream'

const SCHEDULE = {
  v20: { lts: '2023-10-24', end: '2026-04-30' },
  v22: { lts: '2024-10-29', end: '2027-04-30' },
  v24: { lts: '2025-10-28', end: '2028-04-30' },
  v25: { end: '2026-06-01' },
  v27: { lts: '2027-10-20', end: '2030-04-30' },
  v28: { lts: '2026-01-01' },
}

const RELEASES = [
  { version: 'v26.15.0', date: '2026-12-07', security: true },
  { version: 'v24.24.0', date: '2026-12-07', security: true },
  { version: 'v24.23.0', date: '2026-11-30', security: false },
  { version: 'v24.22.3', date: '2026-11-10', security: true },
  { version: 'v24.18.0', date: '2026-06-23', security: false },
  { version: 'v24.17.1', date: '2026-06-02', security: true },
]

describe('scheduleFindings', () => {
  it('finds nothing where the policy holds the days of every maintained Long Term Support line', () => {
    expect(scheduleFindings(POLICY, SCHEDULE, TODAY)).toEqual([])
  })

  it('fails a line whose days differ from the schedule, and one the schedule no longer holds', () => {
    expect(scheduleFindings(POLICY, { v24: { lts: '2025-10-28', end: '2028-03-31' } }, TODAY)).toEqual([
      {
        severity: 'error',
        subject: 'node-support.json',
        message:
          "holds Node.js 22 as Long Term Support from 2024-10-29 to 2027-04-30, and Node's schedule says no day to no day. Copy the schedule's days.",
      },
      {
        severity: 'error',
        subject: 'node-support.json',
        message:
          "holds Node.js 24 as Long Term Support from 2025-10-28 to 2028-04-30, and Node's schedule says 2025-10-28 to 2028-03-31. Copy the schedule's days.",
      },
    ])
  })

  it('fails a policy that leaves out a line the schedule holds as Long Term Support today', () => {
    expect(scheduleFindings(POLICY, { ...SCHEDULE, v26: { lts: '2026-10-28', end: '2029-04-30' } }, TODAY)).toEqual([
      {
        severity: 'error',
        subject: 'node-support.json',
        message:
          "leaves out Node.js 26, which Node's schedule holds as Long Term Support from 2026-10-28 to 2029-04-30. Add the line with those days and a floor.",
      },
    ])
  })
})

describe('releaseFindings', () => {
  it('finds nothing where the pin lacks no security release of its line', () => {
    expect(releaseFindings('24.24.0', RELEASES, TODAY)).toEqual([])
  })

  it('warns for fourteen days from the oldest security release the pin lacks', () => {
    expect(releaseFindings('24.23.0', RELEASES, '2026-12-21')).toEqual([
      {
        severity: 'warning',
        subject: '.nvmrc',
        message:
          'pins Node.js 24.23.0, which lacks 1 security release of its line, the oldest being 24.24.0 of 2026-12-07. Pin 24.24.0 within 14 days of that day.',
      },
    ])
  })

  it('fails once the oldest security release the pin lacks is more than fourteen days old, and names the newest', () => {
    expect(releaseFindings('24.18.0', RELEASES, TODAY)).toEqual([
      {
        severity: 'error',
        subject: '.nvmrc',
        message:
          'pins Node.js 24.18.0, which lacks 2 security releases of its line, the oldest being 24.22.3 of 2026-11-10. Pin 24.24.0: a pin may lack a security release for 14 days, and those are over.',
      },
    ])
  })
})
