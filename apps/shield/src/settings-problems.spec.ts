import type { ShieldSettings } from './settings'
import { defineReasons } from '@hyperfrontend/server/shield'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { settingsProblems } from './settings-problems'

const SETTINGS: ShieldSettings = config.immutable
const EDGE = SETTINGS.edge as NonNullable<ShieldSettings['edge']>

describe('settingsProblems', () => {
  it('finds nothing wrong with the deployed settings', () => {
    expect(settingsProblems(SETTINGS)).toEqual([])
  })

  it("gives the gateway's report of an unknown host a dubious window of a day", () => {
    const reason = defineReasons(SETTINGS.reasons).find('scan.unknown-host')
    expect({ certainty: reason?.certainty, windowMs: reason?.windowMs, after: reason?.after }).toEqual({
      certainty: 'dubious',
      windowMs: 86400000,
      after: null,
    })
  })

  it('finds nothing wrong without a GitHub source or an edge', () => {
    expect(settingsProblems({ ...SETTINGS, kin: { ranges: [], github: null }, edge: null })).toEqual([])
  })

  it('refuses an empty tenant', () => {
    expect(settingsProblems({ ...SETTINGS, tenant: '' })).toEqual(['tenant must be 1 to 64 characters.'])
  })

  it('refuses settings without callers', () => {
    expect(settingsProblems({ ...SETTINGS, callers: [] })).toEqual(['callers must hold 1 to 32 callers.'])
  })

  it('refuses a malformed caller', () => {
    expect(settingsProblems({ ...SETTINGS, callers: [{ name: 'Bad Name', variable: 'lower', role: 'consumer' }] })).toEqual([
      'callers[0].name must match ^[a-z0-9][a-z0-9-]{0,31}$.',
      'callers[0].variable must match ^[A-Z][A-Z0-9_]{0,63}$.',
    ])
  })

  it('refuses a name and a variable given twice', () => {
    const caller = { name: 'statistics', variable: 'SHIELD_KEY', role: 'consumer' } as const
    expect(settingsProblems({ ...SETTINGS, callers: [caller, caller] })).toEqual([
      'callers[1].name "statistics" is given twice.',
      'callers[1].variable "SHIELD_KEY" is given twice.',
    ])
  })

  it('refuses a kin range that does not parse', () => {
    expect(settingsProblems({ ...SETTINGS, kin: { ...SETTINGS.kin, ranges: [{ range: 'nonsense', why: 'a slip' }] } })).toEqual([
      'kin.ranges[0].range does not parse.',
    ])
  })

  it('refuses a GitHub API that is not https', () => {
    expect(settingsProblems({ ...SETTINGS, kin: { ranges: [], github: { api: 'http://api.test', groups: [] } } })).toEqual([
      'kin.github.api must be an https URL.',
    ])
  })

  it('refuses a malformed edge', () => {
    expect(
      settingsProblems({
        ...SETTINGS,
        edge: { ...EDGE, api: 'https://', environmentId: '', targets: [{ name: 'x', serviceId: '' }], ruleAllowance: 0, callsPerHour: 1 },
      })
    ).toEqual([
      'edge.api must be an https URL.',
      'edge.environmentId must not be empty.',
      'edge.targets[0].serviceId must not be empty.',
      'edge.ruleAllowance must be an integer from 1 to 100.',
      'edge.callsPerHour must be an integer from 2 to 100000.',
    ])
  })
})
