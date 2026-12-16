import { describe, expect, it } from '@hyperfrontend/testing'
import { defineEnvironment } from '../environment/contract'
import { shieldVariables } from './variables'

const environment = defineEnvironment({ shield: shieldVariables() })

describe('shieldVariables', () => {
  it('reads neither variable as null', () => {
    expect(environment.load({}).shield).toEqual({ SHIELD_ORIGIN: null, SHIELD_KEY: null })
  })

  it('reads the origin', () => {
    expect(environment.load({ SHIELD_ORIGIN: 'http://shield.internal:8080' }).shield.SHIELD_ORIGIN).toBe('http://shield.internal:8080')
  })

  it('keeps the key behind reveal', () => {
    expect(environment.load({ SHIELD_KEY: 'k'.repeat(32) }).shield.SHIELD_KEY?.reveal()).toBe('k'.repeat(32))
  })

  it('takes the longest key a connection takes', () => {
    expect(environment.check({ SHIELD_KEY: 'k'.repeat(256) })).toEqual([])
  })

  it.each([
    ['shorter than 32 characters', 'k'.repeat(31)],
    ['longer than 256 characters', 'k'.repeat(257)],
  ])('refuses a key %s', (_name, key) => {
    expect(environment.check({ SHIELD_KEY: key }).map((problem) => problem.name)).toEqual(['SHIELD_KEY'])
  })
})
