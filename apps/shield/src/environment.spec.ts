import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { asDirectory, asToken, environmentShape } from './environment'

describe('environmentShape', () => {
  it('declares where the service listens, its data, the platform token and a key per caller', () => {
    expect(defineEnvironment(environmentShape(config.immutable)).variables.map(({ name }) => name)).toEqual([
      'PORT',
      'HOST',
      'SHIELD_DATA_DIR',
      'SHIELD_RAILWAY_TOKEN',
      'LOGS_ORIGIN',
      'LOGS_KEY',
      'SHIELD_KEY_STATISTICS',
      'SHIELD_KEY_RUN_STATE',
      'SHIELD_KEY_ARTIFACT_HOST',
      'SHIELD_KEY_FORGE',
      'SHIELD_KEY_GATEWAY',
      'SHIELD_KEY_OPERATOR',
    ])
  })
})

describe('asDirectory', () => {
  it('reads an absolute path', () => {
    expect(asDirectory().read('/data')).toBe('/data')
  })

  it('refuses a relative path', () => {
    expect(asDirectory().read('data')).toBeUndefined()
  })
})

describe('asToken', () => {
  it('keeps the token behind reveal', () => {
    expect(asToken().read('a-token')?.reveal()).toBe('a-token')
  })
})
