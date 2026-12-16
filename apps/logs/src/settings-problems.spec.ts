import type { LogsSettings } from './settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { settingsProblems } from './settings-problems'

const SETTINGS: LogsSettings = config.immutable
const WRITER = { name: 'statistics', variable: 'LOGS_KEY', role: 'writer' } as const

describe('settingsProblems', () => {
  it('finds nothing wrong with the deployed settings', () => {
    expect(settingsProblems(SETTINGS)).toEqual([])
  })

  it('refuses an empty tenant', () => {
    expect(settingsProblems({ ...SETTINGS, tenant: '' })).toEqual(['tenant must be 1 to 64 characters.'])
  })

  it('refuses settings without a writer', () => {
    expect(settingsProblems({ ...SETTINGS, callers: [{ name: 'operator', variable: 'LOGS_KEY_OPERATOR', role: 'operator' }] })).toEqual([
      'callers must hold a writer.',
    ])
  })

  it('refuses more callers than the kernel holds keys', () => {
    const callers = Array.from({ length: 33 }, (_, index) => ({ ...WRITER, name: `writer-${index}`, variable: `LOGS_KEY_${index}` }))
    expect(settingsProblems({ ...SETTINGS, callers })).toEqual(['callers must hold at most 32 callers.'])
  })

  it('refuses a malformed caller', () => {
    expect(settingsProblems({ ...SETTINGS, callers: [{ name: 'Bad Name', variable: 'lower', role: 'writer' }] })).toEqual([
      'callers[0].name must match ^[a-z0-9][a-z0-9-]{0,31}$.',
      'callers[0].variable must match ^[A-Z][A-Z0-9_]{0,63}$.',
    ])
  })

  it('refuses a name and a variable given twice', () => {
    expect(settingsProblems({ ...SETTINGS, callers: [WRITER, WRITER] })).toEqual([
      'callers[1].name "statistics" is given twice.',
      'callers[1].variable "LOGS_KEY" is given twice.',
    ])
  })

  it.each([
    ['no day', { days: 0, lines: 1000 }, 'retention.days must be an integer from 1 to 366.'],
    ['a part of a day', { days: 1.5, lines: 1000 }, 'retention.days must be an integer from 1 to 366.'],
    ['more days than a year', { days: 367, lines: 1000 }, 'retention.days must be an integer from 1 to 366.'],
    ['too few lines', { days: 7, lines: 999 }, 'retention.lines must be an integer from 1000 to 10000000.'],
    ['too many lines', { days: 7, lines: 10000001 }, 'retention.lines must be an integer from 1000 to 10000000.'],
  ])('refuses a retention of %s', (_name, retention, problem) => {
    expect(settingsProblems({ ...SETTINGS, retention })).toEqual([problem])
  })
})
