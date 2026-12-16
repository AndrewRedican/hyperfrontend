import { describe, expect, it } from '@hyperfrontend/testing'
import { defineEnvironment } from '../environment/contract'
import { lineVariables } from './variables'

const environment = defineEnvironment({ logs: lineVariables() })

describe('lineVariables', () => {
  it.each([
    ['unset', {}],
    ['empty', { LOGS_ORIGIN: '', LOGS_KEY: '' }],
  ])('reads variables that are %s as null', (_name, record) => {
    expect(environment.load(record).logs).toEqual({ LOGS_ORIGIN: null, LOGS_KEY: null })
  })

  it('reads an origin of the private network', () => {
    expect(environment.load({ LOGS_ORIGIN: 'http://logs.internal:8080' }).logs.LOGS_ORIGIN).toBe('http://logs.internal:8080')
  })

  it('keeps the key behind reveal', () => {
    expect(environment.load({ LOGS_KEY: 'k'.repeat(32) }).logs.LOGS_KEY?.reveal()).toBe('k'.repeat(32))
  })

  it.each(['short', 'k'.repeat(257), `${'k'.repeat(40)} k`, `${'k'.repeat(40)}!`])('refuses the key %j without quoting it', (key) => {
    const expected = 'a key of 32 to 256 characters of A-Z, a-z, 0-9 and "+/=_-"'
    expect(environment.check({ LOGS_KEY: key })).toEqual([{ name: 'LOGS_KEY', group: 'logs', problem: 'malformed', expected }])
  })
})
