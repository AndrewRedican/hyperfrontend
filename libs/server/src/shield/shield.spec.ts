import type { LocalExclusionOptions, OffenceReport } from './shield'
import { describe, expect, it } from '@hyperfrontend/testing'
import { defineReasons } from './reasons'
import { createLocalExclusions, localShield } from './shield'

const NOW = 1700000000000
const DAY = 86400000
const HOLD = 600000
const catalog = defineReasons()

/**
 * Builds an offence.
 *
 * @param code - The reason code.
 * @param address - The client's address.
 * @returns The offence a step would report.
 */
function offence(code: string, address = '203.0.113.7'): OffenceReport {
  return { address, code, method: 'GET', path: '/wp-login.php' }
}

/**
 * Builds local exclusions on a clock a spec moves.
 *
 * @param changes - Options to replace.
 * @returns The exclusions, and the clock's setter.
 */
function setup(changes: Partial<LocalExclusionOptions> = {}): {
  local: ReturnType<typeof createLocalExclusions>
  at: (time: number) => void
} {
  let time = NOW
  const local = createLocalExclusions({ service: 'statistics', catalog, now: () => time, holdMs: null, kin: () => false, ...changes })
  return {
    local,
    at: (next: number) => {
      time = next
    },
  }
}

/**
 * Names the 10000 addresses that fill a process's local exclusions.
 *
 * @param count - How many.
 * @returns Public IPv4 addresses, one per subject.
 */
function addresses(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `11.${index >> 8}.${index & 255}.1`)
}

describe('createLocalExclusions', () => {
  it('excludes a client of a definite offence indefinitely', () => {
    const { local } = setup()
    local.add(offence('scan.wordpress'))
    expect(local.find('203.0.113.7')).toEqual({
      range: '203.0.113.7/32',
      since: NOW,
      until: null,
      reasons: [{ code: 'scan.wordpress', at: NOW, note: null, evidence: { method: 'GET', path: '/wp-login.php', service: 'statistics' } }],
    })
  })

  it('answers the cause it recorded', () => {
    expect(setup().local.add(offence('scan.php'))).toEqual({
      code: 'scan.php',
      at: NOW,
      note: null,
      evidence: { method: 'GET', path: '/wp-login.php', service: 'statistics' },
    })
  })

  it('excludes the whole IPv6 /64 of an offender', () => {
    const { local } = setup()
    local.add(offence('scan.vcs', '2001:db8:1:2::9'))
    expect(local.find('2001:db8:1:2:ffff::1')?.range).toBe('2001:db8:1:2::/64')
  })

  it('gives a kin address the reason window', () => {
    const { local } = setup({ kin: () => true })
    local.add(offence('scan.wordpress'))
    expect(local.find('203.0.113.7')?.until).toBe(NOW + DAY)
  })

  it('holds an indefinite exclusion for no longer than the hold', () => {
    const { local } = setup({ holdMs: HOLD })
    local.add(offence('scan.wordpress'))
    expect(local.find('203.0.113.7')?.until).toBe(NOW + HOLD)
  })

  it('keeps a window shorter than the hold', () => {
    const { local } = setup({ holdMs: 2 * DAY, kin: () => true })
    local.add(offence('scan.wordpress'))
    expect(local.find('203.0.113.7')?.until).toBe(NOW + DAY)
  })

  it('stops excluding once the hold has passed', () => {
    const { local, at } = setup({ holdMs: HOLD })
    local.add(offence('scan.wordpress'))
    at(NOW + HOLD)
    expect(local.find('203.0.113.7')).toBeNull()
  })

  it('keeps the start and every other code when a client offends again', () => {
    const { local, at } = setup()
    local.add(offence('scan.wordpress'))
    at(NOW + 1000)
    local.add(offence('scan.vcs'))
    at(NOW + 2000)
    local.add(offence('scan.wordpress'))
    const found = local.find('203.0.113.7')
    expect({ since: found?.since, codes: found?.reasons.map((cause) => `${cause.code}@${cause.at - NOW}`) }).toEqual({
      since: NOW,
      codes: ['scan.vcs@1000', 'scan.wordpress@2000'],
    })
  })

  it('starts again after an exclusion has ended', () => {
    const { local, at } = setup({ holdMs: HOLD })
    local.add(offence('scan.wordpress'))
    at(NOW + HOLD + 1)
    local.add(offence('scan.php'))
    expect(local.find('203.0.113.7')?.reasons.map((cause) => cause.code)).toEqual(['scan.php'])
  })

  it('cuts the evidence to keepable text', () => {
    expect(
      setup().local.add({ address: '203.0.113.7', code: 'scan.php', method: 'PROPFIND-EXTENDED-X', path: `/\u0000${'x'.repeat(300)}.php` })
        ?.evidence
    ).toEqual({
      method: 'PROPFIND-EXTENDE',
      path: `/?${'x'.repeat(198)}`,
      service: 'statistics',
    })
  })

  it.each([
    ['a code the catalog does not hold', offence('scan.nothing')],
    ['a code that is no exclusion', offence('allow.ci')],
    ['an address that does not parse', offence('scan.php', 'unknown')],
    ['an address that is not public', offence('scan.php', '100.64.0.3')],
  ])('records nothing for %s', (_case, report) => {
    expect(setup().local.add(report)).toBeNull()
  })

  it('answers the cause of a reason that takes repeated offences', () => {
    expect(setup().local.add(offence('rate.exceeded'))?.code).toBe('rate.exceeded')
  })

  it('leaves a reason that takes repeated offences to the central shield', () => {
    const { local } = setup()
    local.add(offence('rate.exceeded'))
    expect(local.find('203.0.113.7')).toBeNull()
  })

  it('finds nothing for text that is no address', () => {
    expect(setup().local.find('unknown')).toBeNull()
  })

  it('still answers the cause of a new client once it holds as many as it may', () => {
    const { local } = setup()
    addresses(10000).forEach((address) => local.add(offence('scan.php', address)))
    expect(local.add(offence('scan.php'))?.code).toBe('scan.php')
  })

  it('holds no new client once it holds as many as it may', () => {
    const { local } = setup()
    addresses(10000).forEach((address) => local.add(offence('scan.php', address)))
    local.add(offence('scan.php'))
    expect(local.find('203.0.113.7')).toBeNull()
  })

  it('still extends a client it holds once it holds as many as it may', () => {
    const { local } = setup()
    local.add(offence('scan.php'))
    addresses(9999).forEach((address) => local.add(offence('scan.php', address)))
    local.add(offence('scan.vcs'))
    expect(local.find('203.0.113.7')?.reasons.map((cause) => cause.code)).toEqual(['scan.php', 'scan.vcs'])
  })

  it('drops the exclusions that have ended to make room', () => {
    const { local, at } = setup({ holdMs: HOLD })
    local.add(offence('scan.php', '198.51.100.1'))
    at(NOW + HOLD / 2)
    addresses(9999).forEach((address) => local.add(offence('scan.php', address)))
    at(NOW + HOLD + 1)
    local.add(offence('scan.php'))
    expect(local.find('203.0.113.7')?.range).toBe('203.0.113.7/32')
  })
})

describe('createLocalExclusions release', () => {
  it('lets go of the exclusion of an address', () => {
    const { local } = setup()
    local.add(offence('scan.wordpress'))
    local.release('203.0.113.7')
    expect(local.find('203.0.113.7')).toBeNull()
  })

  it('lets go of an IPv6 address by its /64', () => {
    const { local } = setup()
    local.add(offence('scan.wordpress', '2001:db8:1:2::9'))
    local.release('2001:db8:1:2::1')
    expect(local.find('2001:db8:1:2::9')).toBeNull()
  })

  it('ignores text that is no address', () => {
    const { local } = setup()
    local.add(offence('scan.wordpress'))
    local.release('nonsense')
    expect(local.find('203.0.113.7')?.range).toBe('203.0.113.7/32')
  })
})

describe('localShield', () => {
  it('excludes the client of a reported offence', () => {
    const shield = localShield({ service: 'statistics', catalog }, { now: () => NOW })
    shield.report(offence('scan.wordpress'))
    expect(shield.find('203.0.113.7')?.until).toBeNull()
  })

  it('applies the kin test it is given', () => {
    const shield = localShield({ service: 'statistics', catalog, kin: () => true }, { now: () => NOW })
    shield.report(offence('scan.wordpress'))
    expect(shield.find('203.0.113.7')?.until).toBe(NOW + DAY)
  })

  it('runs on the wall clock when given none', () => {
    const shield = localShield({ service: 'statistics', catalog })
    const before = Date.now()
    shield.report(offence('scan.wordpress'))
    expect((shield.find('203.0.113.7')?.since ?? 0) >= before).toBe(true)
  })

  it('names its service and its catalog', () => {
    const shield = localShield({ service: 'statistics', catalog })
    expect({ service: shield.service, catalog: shield.catalog }).toEqual({ service: 'statistics', catalog })
  })

  it('closes at once', async () => {
    await expect(localShield({ service: 'statistics', catalog }).close()).resolves.toBeUndefined()
  })
})
