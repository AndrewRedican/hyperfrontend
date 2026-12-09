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

  it('refuses a key shorter than 32 characters', () => {
    expect(environment.check({ SHIELD_KEY: 'short' }).map((problem) => problem.name)).toEqual(['SHIELD_KEY'])
  })
})
