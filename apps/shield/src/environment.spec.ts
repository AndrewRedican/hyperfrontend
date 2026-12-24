import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { asDirectory, asProjectToken, asToken, environmentShape } from './environment'

describe('environmentShape', () => {
  it('declares where the service listens, its data, the platform tokens and a key per caller', () => {
    expect(defineEnvironment(environmentShape(config.immutable)).variables.map(({ name }) => name)).toEqual([
      'PORT',
      'HOST',
      'SHIELD_DATA_DIR',
      'SHIELD_RAILWAY_TOKEN',
      'SHIELD_RAILWAY_PROJECT_TOKEN',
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

describe('asProjectToken', () => {
  it('keeps the token behind reveal', () => {
    expect(asProjectToken().read('0f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a')?.reveal()).toBe('0f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a')
  })

  it.each([
    ['a line break after it', 'a-project-token\n'],
    ['the name of its header before it', 'Project-Access-Token: a-project-token'],
    ['a character outside ASCII', 'a-project-tok\u00e9n'],
  ])('refuses a token with %s', (_title, raw) => {
    expect(asProjectToken().read(raw)).toBeUndefined()
  })
})

describe('the environment of the edge', () => {
  it('names a malformed project token without repeating it', () => {
    expect(
      defineEnvironment(environmentShape(config.immutable)).check({
        SHIELD_DATA_DIR: '/data',
        SHIELD_RAILWAY_PROJECT_TOKEN: 'a secret value',
      })
    ).toEqual([
      {
        name: 'SHIELD_RAILWAY_PROJECT_TOKEN',
        group: 'edge',
        problem: 'malformed',
        expected: 'a platform project token: printable ASCII without spaces',
      },
    ])
  })
})
