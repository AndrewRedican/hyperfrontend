import { describe, expect, it } from 'vitest'
import { parseReportOptions } from './options'

describe('parseReportOptions', () => {
  it('reports the last seven days, ten rows, as text by default', () => {
    expect(parseReportOptions([])).toEqual({
      ok: true,
      options: { range: { startDate: '6daysAgo', endDate: 'today', label: 'last 7 days' }, top: 10, json: false },
    })
  })

  it('counts today among the days of --since', () => {
    expect(parseReportOptions(['--since', '1d'])).toEqual({
      ok: true,
      options: { range: { startDate: 'today', endDate: 'today', label: 'today' }, top: 10, json: false },
    })
  })

  it('takes a calendar range, a row count and json', () => {
    expect(parseReportOptions(['--from', '2026-12-01', '--to', '2026-12-31', '--top', '20', '--json'])).toEqual({
      ok: true,
      options: { range: { startDate: '2026-12-01', endDate: '2026-12-31', label: '2026-12-01 to 2026-12-31' }, top: 20, json: true },
    })
  })

  it.each([
    [['--since', '0d'], '--since takes a number of days from 1d to 426d'],
    [['--since', '427d'], '--since takes a number of days from 1d to 426d'],
    [['--since', 'week'], '--since takes a number of days from 1d to 426d'],
    [['--top', '0'], '--top takes a whole number from 1 to 50'],
    [['--top', '2.5'], '--top takes a whole number from 1 to 50'],
    [['--top'], '--top needs a value'],
    [['--since', '--json'], '--since needs a value'],
    [['--from', '2026-12-01'], '--from and --to go together'],
    [['--from', '2026-02-30', '--to', '2026-03-01'], '--from and --to take dates written YYYY-MM-DD'],
    [['--from', '2026-12-31', '--to', '2026-12-01'], '--from must not be later than --to'],
    [['--since', '7d', '--to', '2026-12-01'], '--since cannot be combined with --from or --to'],
    [['--everything'], 'unknown option "--everything"'],
  ])('refuses %j', (argv, problem) => {
    expect(parseReportOptions(argv)).toEqual({ ok: false, problem })
  })
})
