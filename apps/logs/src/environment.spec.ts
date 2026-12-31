import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { asCallerKey, asDirectory, environmentShape } from './environment'

describe('environmentShape', () => {
  it('declares where the service listens, its data and a key per caller', () => {
    expect(defineEnvironment(environmentShape(config.immutable)).variables.map(({ name }) => name)).toEqual([
      'PORT',
      'HOST',
      'LOGS_DATA_DIR',
      'LOGS_KEY_STATISTICS',
      'LOGS_KEY_RUN_STATE',
      'LOGS_KEY_ARTIFACT_HOST',
      'LOGS_KEY_SHIELD',
      'LOGS_KEY_FORGE',
      'LOGS_KEY_GATEWAY',
      'LOGS_KEY_FEEDBACK',
      'LOGS_KEY_OPERATOR',
    ])
  })

  it('listens on every interface, IPv6 included, unless it is told otherwise', () => {
    expect(defineEnvironment(environmentShape(config.immutable)).load({ LOGS_DATA_DIR: '/data' }).http).toEqual({ PORT: 8080, HOST: '::' })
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

describe('asCallerKey', () => {
  it('keeps the key behind reveal', () => {
    expect(asCallerKey().read('k'.repeat(32))?.reveal()).toBe('k'.repeat(32))
  })

  it('refuses a key of fewer than 32 characters', () => {
    expect(asCallerKey().read('k'.repeat(31))).toBeUndefined()
  })
})
