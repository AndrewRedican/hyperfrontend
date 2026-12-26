import { defineEnvironment } from '@hyperfrontend/server/environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS, WEBHOOK_SECRET } from './__test-utils__/run'
import { asCount, asDirectory, asGatewayKey, asWebhookSecret, environmentShape } from './environment'

describe('asCount', () => {
  it.each([
    ['500', 500],
    ['1', 1],
    ['100000', 100000],
    ['0', undefined],
    ['100001', undefined],
    ['5e2', undefined],
    ['0500', undefined],
    ['-5', undefined],
    ['', undefined],
  ])('reads %j', (raw, expected) => {
    expect(asCount(1, 100000).read(raw)).toBe(expected)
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

describe('RUN_STATE_ALLOWED_ORIGINS', () => {
  it('reads the site and a pattern of its previews', () => {
    expect(
      environmentShape(SETTINGS).site.RUN_STATE_ALLOWED_ORIGINS.reader.read('https://site.example,https://site-*-team.host.example')
    ).toEqual(['https://site.example', 'https://site-*-team.host.example'])
  })

  it('refuses a pattern whose "*" is outside the first label', () => {
    expect(environmentShape(SETTINGS).site.RUN_STATE_ALLOWED_ORIGINS.reader.read('https://site.*.example')).toBeUndefined()
  })
})

describe('asWebhookSecret', () => {
  it('reads a secret of 32 characters or more', () => {
    expect(asWebhookSecret().read(WEBHOOK_SECRET)?.reveal()).toBe(WEBHOOK_SECRET)
  })

  it('refuses a secret shorter than 32 characters', () => {
    expect(asWebhookSecret().read('x'.repeat(31))).toBeUndefined()
  })

  it('never prints the secret it read', () => {
    expect(String(asWebhookSecret().read(WEBHOOK_SECRET))).toBe('[secret]')
  })
})

describe("a repository's webhook secret", () => {
  const environment = defineEnvironment(environmentShape(SETTINGS))
  const base = {
    RUN_STATE_ALLOWED_ORIGINS: 'https://site.example',
    RUN_STATE_DATA_DIR: '/data',
    RUN_STATE_KEY_KEYED: 'k'.repeat(32),
    RUN_STATE_GATEWAY_KEY: 'g'.repeat(32),
  }

  it('is read as null where it is not set, so the service boots without it', () => {
    expect(environment.load(base).webhooks).toEqual({ RUN_STATE_WEBHOOK_ACME: null })
  })

  it('is refused where it is set too short, without its value', () => {
    expect(environment.check({ ...base, RUN_STATE_WEBHOOK_ACME: 'short' })).toEqual([
      { name: 'RUN_STATE_WEBHOOK_ACME', group: 'webhooks', problem: 'malformed', expected: 'a secret of at least 32 characters' },
    ])
  })
})

describe('asGatewayKey', () => {
  it.each([
    ['32 visible characters', 'k'.repeat(32)],
    ['512 visible characters', 'k'.repeat(512)],
    ['punctuation and digits alone', '!"#$%&\'()*+,-./0123456789:;<=>?@[\\]^_`{|}~'],
  ])('reads a key of %s', (_name, raw) => {
    expect(asGatewayKey().read(raw)?.reveal()).toBe(raw)
  })

  it.each([
    ['31 characters', 'k'.repeat(31)],
    ['513 characters', 'k'.repeat(513)],
    ['a space', `${'k'.repeat(16)} ${'k'.repeat(16)}`],
    ['a character outside ASCII', `${'k'.repeat(32)}é`],
    ['a line feed at its end', `${'k'.repeat(32)}\n`],
  ])('refuses a key with %s', (_name, raw) => {
    expect(asGatewayKey().read(raw)).toBeUndefined()
  })

  it('never prints the key it read', () => {
    expect(String(asGatewayKey().read('k'.repeat(32)))).toBe('[secret]')
  })
})

describe('RUN_STATE_GATEWAY_KEY', () => {
  const environment = defineEnvironment(environmentShape(SETTINGS))
  const base = { RUN_STATE_ALLOWED_ORIGINS: 'https://site.example', RUN_STATE_DATA_DIR: '/data', RUN_STATE_KEY_KEYED: 'k'.repeat(32) }

  it('is required, so the service never starts open to whatever can reach it', () => {
    expect(environment.check(base)).toEqual([
      { name: 'RUN_STATE_GATEWAY_KEY', group: 'http', problem: 'missing', expected: 'a key of 32 to 512 visible characters' },
    ])
  })

  it('is refused where it is malformed, by its name and without its value', () => {
    expect(environment.check({ ...base, RUN_STATE_GATEWAY_KEY: 'short' })).toEqual([
      { name: 'RUN_STATE_GATEWAY_KEY', group: 'http', problem: 'malformed', expected: 'a key of 32 to 512 visible characters' },
    ])
  })
})

describe('HOST', () => {
  it('is every IPv6 and IPv4 interface by default, so the private network reaches the service', () => {
    const base = {
      RUN_STATE_ALLOWED_ORIGINS: 'https://site.example',
      RUN_STATE_DATA_DIR: '/data',
      RUN_STATE_KEY_KEYED: 'k'.repeat(32),
      RUN_STATE_GATEWAY_KEY: 'g'.repeat(32),
    }
    expect(defineEnvironment(environmentShape(SETTINGS)).load(base).http.HOST).toBe('::')
  })
})
