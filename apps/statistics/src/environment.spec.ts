import { describe, expect, it } from '@hyperfrontend/testing'
import { asCount, asDirectory, asGatewayKey, asToken, environment, environmentShape } from './environment'

describe('asCount', () => {
  it.each([
    ['600', 600],
    ['0', undefined],
    ['1000001', undefined],
    ['6e2', undefined],
    ['0600', undefined],
  ])('reads %s as %s', (raw, count) => {
    expect(asCount(1, 1000000).read(raw)).toBe(count)
  })
})

describe('asDirectory', () => {
  it('reads an absolute path as it is written', () => {
    expect(asDirectory().read('/data')).toBe('/data')
  })
})

describe('asToken', () => {
  it('keeps the token behind reveal', () => {
    expect(asToken().read('github_pat_abc')?.reveal()).toBe('github_pat_abc')
  })

  it('prints nothing of the token', () => {
    expect(String(asToken().read('github_pat_abc'))).toBe('[object Object]')
  })
})

describe('STATISTICS_ALLOWED_ORIGINS', () => {
  it('reads the site and a pattern of its previews', () => {
    expect(environmentShape.site.STATISTICS_ALLOWED_ORIGINS.reader.read('https://site.example,https://site-*-team.host.example')).toEqual([
      'https://site.example',
      'https://site-*-team.host.example',
    ])
  })

  it('refuses a pattern whose "*" is outside the first label', () => {
    expect(environmentShape.site.STATISTICS_ALLOWED_ORIGINS.reader.read('https://site.*.example')).toBeUndefined()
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

describe('STATISTICS_GATEWAY_KEY', () => {
  const base = { STATISTICS_ALLOWED_ORIGINS: 'https://site.example', STATISTICS_DATA_DIR: '/data' }

  it('is required, so the service never starts open to whatever can reach it', () => {
    expect(environment.check(base)).toEqual([
      { name: 'STATISTICS_GATEWAY_KEY', group: 'http', problem: 'missing', expected: 'a key of 32 to 512 visible characters' },
    ])
  })

  it('is refused where it is malformed, by its name and without its value', () => {
    expect(environment.check({ ...base, STATISTICS_GATEWAY_KEY: 'short' })).toEqual([
      { name: 'STATISTICS_GATEWAY_KEY', group: 'http', problem: 'malformed', expected: 'a key of 32 to 512 visible characters' },
    ])
  })
})

describe('HOST', () => {
  it('is every IPv6 and IPv4 interface by default, so the private network reaches the service', () => {
    const base = {
      STATISTICS_ALLOWED_ORIGINS: 'https://site.example',
      STATISTICS_DATA_DIR: '/data',
      STATISTICS_GATEWAY_KEY: 'g'.repeat(32),
    }
    expect(environment.load(base).http.HOST).toBe('::')
  })
})
