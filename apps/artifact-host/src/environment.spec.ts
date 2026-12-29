import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { asCount, asDirectory, environmentShape } from './environment'

describe('asCount', () => {
  it.each([
    ['600', 600],
    ['1', 1],
    ['1000000', 1000000],
    ['0', undefined],
    ['1000001', undefined],
    ['6e2', undefined],
    ['0600', undefined],
    ['-6', undefined],
    ['', undefined],
  ])('reads %j', (raw, expected) => {
    expect(asCount(1, 1000000).read(raw)).toBe(expected)
  })

  it('says what it expects', () => {
    expect(asCount(0, 16).expected).toBe('a whole number between 0 and 16')
  })
})

describe('asDirectory', () => {
  it.each([
    ['/data', '/data'],
    ['data', undefined],
    ['./data', undefined],
  ])('reads %j', (raw, expected) => {
    expect(asDirectory().read(raw)).toBe(expected)
  })
})

describe('environmentShape', () => {
  it.each([
    [
      'the deployed settings',
      config.immutable,
      [
        'PORT',
        'HOST',
        'ARTIFACT_HOST_TRUSTED_PROXY_HOPS',
        'ARTIFACT_HOST_DATA_DIR',
        'ARTIFACT_HOST_REQUESTS_PER_MINUTE',
        'ARTIFACT_HOST_BYTES_PER_HOUR',
        'ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY',
        'SHIELD_ORIGIN',
        'SHIELD_KEY',
        'LOGS_ORIGIN',
        'LOGS_KEY',
      ],
    ],
    [
      'settings that hold a service key',
      {
        ...config.immutable,
        keys: [{ name: 'local', variable: 'ARTIFACT_HOST_KEY_LOCAL', tenant: 'hyperfrontend', role: 'releases:publish' }],
      },
      [
        'PORT',
        'HOST',
        'ARTIFACT_HOST_TRUSTED_PROXY_HOPS',
        'ARTIFACT_HOST_DATA_DIR',
        'ARTIFACT_HOST_REQUESTS_PER_MINUTE',
        'ARTIFACT_HOST_BYTES_PER_HOUR',
        'ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY',
        'SHIELD_ORIGIN',
        'SHIELD_KEY',
        'LOGS_ORIGIN',
        'LOGS_KEY',
        'ARTIFACT_HOST_KEY_LOCAL',
      ],
    ],
  ])('declares the variables of %s, one for the secret of each key', (_name, settings, names) => {
    expect(defineEnvironment(environmentShape(settings)).variables.map(({ name }) => name)).toEqual(names)
  })
})

describe('HOST', () => {
  it('is every IPv6 and IPv4 interface by default, so the private network reaches the service', () => {
    expect(defineEnvironment(environmentShape(config.immutable)).load({ ARTIFACT_HOST_DATA_DIR: '/data' }).http.HOST).toBe('::')
  })
})
