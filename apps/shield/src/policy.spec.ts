import type { Actor } from '@hyperfrontend/server/identity'
import type { MetadataStore } from '@hyperfrontend/server/store'
import type { Kin } from './kin'
import type { Offence } from './policy'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { defineReasons } from '@hyperfrontend/server/shield'
import { memoryAuditLog, memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createPolicy } from './policy'
import { openLedger } from './state/ledger'

const TENANT = 'hyperfrontend'
const START = 1796601600000
const HOUR = 3600000
const DAY = 86400000
const OPERATOR = {
  issuer: 'urn:service-keys:shield',
  subject: 'operator',
  tenant: TENANT,
  credential: { kind: 'key', id: 'operator', via: null },
} as unknown as Actor

/**
 * Builds an offence of a code from an address.
 *
 * @param code - The reason code.
 * @param address - The client's address.
 * @returns The offence, as a consumer would report it.
 */
const offence = (code: string, address = '203.0.113.7'): Offence => ({
  address,
  code,
  evidence: { method: 'GET', path: '/wp-login.php', service: 'statistics' },
})

/**
 * Builds a policy on memory stores, with a kin test and a clock the spec moves.
 *
 * @param kin - The addresses that are kin.
 * @param store - The metadata store; a memory one when omitted.
 * @returns The policy, its ledger, its audit log and its clock.
 */
const built = async (kin: readonly string[] = [], store: MetadataStore = memoryMetadataStore()) => {
  const clock = { now: START }
  const ledger = await openLedger(store, TENANT, () => undefined)
  const audit = memoryAuditLog()
  const kinTest: Kin = { size: kin.length, holds: (address) => kin.includes(address), refresh: async () => 0 }
  const policy = createPolicy({ ledger, catalog: defineReasons(), kin: kinTest, audit, tenant: TENANT, now: () => clock.now })
  return { policy, ledger, audit, clock }
}

describe('createPolicy: offences', () => {
  it('excludes a definite offence indefinitely', async () => {
    const { policy, ledger } = await built()
    await policy.offence(offence('scan.wordpress'))
    expect(ledger.exclusion('203.0.113.7/32')?.until).toBeNull()
  })

  it('answers excluded for a first offence', async () => {
    const { policy } = await built()
    expect(await policy.offence(offence('scan.wordpress'))).toBe('excluded')
  })

  it('records the exclusion with its code, its end and its evidence', async () => {
    const { policy, audit } = await built()
    await policy.offence(offence('scan.wordpress'))
    expect((await audit.read(TENANT)).data.map(({ action, target, detail }) => ({ action, target, detail }))).toEqual([
      {
        action: 'exclusion.added',
        target: '203.0.113.7/32',
        detail: { code: 'scan.wordpress', until: 'never', service: 'statistics', method: 'GET', path: '/wp-login.php' },
      },
    ])
  })

  it('gives a definite offence from a kin address only its window', async () => {
    const { policy, ledger } = await built(['203.0.113.7'])
    await policy.offence(offence('scan.wordpress'))
    expect(ledger.exclusion('203.0.113.7/32')?.until).toBe(START + DAY)
  })

  it('gives a dubious offence its window', async () => {
    const { policy, ledger } = await built()
    await policy.offence(offence('scan.config-file'))
    expect(ledger.exclusion('203.0.113.7/32')?.until).toBe(START + 7 * DAY)
  })

  it('doubles the window of a repeat while it is open', async () => {
    const { policy, ledger, clock } = await built()
    await policy.offence(offence('scan.config-file'))
    clock.now += DAY
    await policy.offence(offence('scan.config-file'))
    expect(ledger.exclusion('203.0.113.7/32')?.until).toBe(START + DAY + 14 * DAY)
  })

  it('answers extended for a repeat that lengthens the exclusion', async () => {
    const { policy, clock } = await built()
    await policy.offence(offence('scan.config-file'))
    clock.now += DAY
    expect(await policy.offence(offence('scan.config-file'))).toBe('extended')
  })

  it('answers standing for an offence that changes nothing', async () => {
    const { policy } = await built()
    await policy.offence(offence('scan.wordpress'))
    expect(await policy.offence(offence('scan.wordpress'))).toBe('standing')
  })

  it('adds a second reason to an indefinite exclusion', async () => {
    const { policy, ledger } = await built()
    await policy.offence(offence('scan.wordpress'))
    await policy.offence(offence('scan.php'))
    expect(ledger.exclusion('203.0.113.7/32')?.reasons.map((cause) => cause.code)).toEqual(['scan.wordpress', 'scan.php'])
  })

  it('starts afresh once an exclusion has ended', async () => {
    const { policy, clock } = await built()
    await policy.offence(offence('scan.config-file'))
    clock.now += 8 * DAY
    expect(await policy.offence(offence('scan.config-file'))).toBe('excluded')
  })

  it('excludes an IPv6 client by its /64', async () => {
    const { policy, ledger } = await built()
    await policy.offence(offence('scan.php', '2001:db8:1:2::9'))
    expect(ledger.exclusion('2001:db8:1:2::/64')).not.toBeNull()
  })

  it('answers unknown for a code that is no exclusion', async () => {
    const { policy } = await built()
    expect([await policy.offence(offence('allow.ci')), await policy.offence(offence('scan.nothing'))]).toEqual(['unknown', 'unknown'])
  })

  it('answers unknown for an address that does not parse', async () => {
    const { policy } = await built()
    expect(await policy.offence(offence('scan.php', 'nonsense'))).toBe('unknown')
  })

  it('ignores a non-public address and records why', async () => {
    const { policy, audit } = await built()
    await policy.offence(offence('scan.php', '100.64.0.3'))
    expect((await audit.read(TENANT)).data[0]?.detail).toEqual({
      code: 'scan.php',
      because: 'ignored.infrastructure',
      service: 'statistics',
    })
  })

  it('ignores an address an allowance covers and records why', async () => {
    const { policy, audit } = await built()
    await policy.allow({ range: '203.0.113.0/24', codes: ['allow.ci'], note: null }, OPERATOR)
    expect([await policy.offence(offence('scan.php')), (await audit.read(TENANT)).data[0]?.detail]).toEqual([
      'ignored',
      { code: 'scan.php', because: 'ignored.allowed', allowance: '203.0.113.0/24', service: 'statistics' },
    ])
  })

  it('counts a reason that takes repeats until it reaches its threshold', async () => {
    const { policy } = await built()
    const outcomes = []
    for (let index = 0; index < 60; index += 1) {
      outcomes.push(await policy.offence(offence('rate.exceeded')))
    }
    expect([outcomes[58], outcomes[59]]).toEqual(['counted', 'excluded'])
  })

  it('forgets repeats older than the threshold counts', async () => {
    const { policy, clock } = await built()
    for (let index = 0; index < 59; index += 1) {
      await policy.offence(offence('rate.exceeded'))
    }
    clock.now += HOUR
    expect(await policy.offence(offence('rate.exceeded'))).toBe('counted')
  })

  it('forgets every count once it remembers too many clients', async () => {
    const { policy } = await built()
    for (let index = 0; index < 59; index += 1) {
      await policy.offence(offence('rate.exceeded'))
    }
    for (let index = 0; index < 10000; index += 1) {
      await policy.offence(offence('rate.exceeded', `11.0.${index >> 8}.${index & 255}`))
    }
    expect(await policy.offence(offence('rate.exceeded'))).toBe('counted')
  })

  it('goes on deciding after a decision failed', async () => {
    const store = memoryMetadataStore()
    let fail = true
    const failing: MetadataStore = {
      ...store,
      put: async (...args) => {
        if (fail) {
          fail = false
          throw createError('disk full')
        }
        return store.put(...args)
      },
    }
    const { policy } = await built([], failing)
    await policy.offence(offence('scan.php', '203.0.113.8')).catch(() => undefined)
    expect(await policy.offence(offence('scan.php'))).toBe('excluded')
  })
})

describe('createPolicy: orders', () => {
  it('excludes indefinitely by a definite code', async () => {
    const { policy } = await built()
    expect(
      (await policy.exclude({ range: '203.0.113.0/24', codes: ['manual.abuse'], forMs: undefined, note: null }, OPERATOR)).until
    ).toBeNull()
  })

  it('excludes for the longest window of dubious codes', async () => {
    const { policy } = await built()
    expect(
      (await policy.exclude({ range: '203.0.113.0/24', codes: ['rate.exceeded', 'manual.review'], forMs: undefined, note: null }, OPERATOR))
        .until
    ).toBe(START + 7 * DAY)
  })

  it('excludes for the length ordered', async () => {
    const { policy } = await built()
    expect((await policy.exclude({ range: '203.0.113.0/24', codes: ['manual.abuse'], forMs: HOUR, note: null }, OPERATOR)).until).toBe(
      START + HOUR
    )
  })

  it('excludes indefinitely when ordered so', async () => {
    const { policy } = await built()
    expect(
      (await policy.exclude({ range: '203.0.113.0/24', codes: ['manual.review'], forMs: null, note: null }, OPERATOR)).until
    ).toBeNull()
  })

  it('records the operator, the codes and the note', async () => {
    const { policy, audit } = await built()
    await policy.exclude({ range: '203.0.113.0/24', codes: ['manual.abuse'], forMs: null, note: 'scraping' }, OPERATOR)
    expect((await audit.read(TENANT)).data.map(({ action, actor, detail }) => ({ action, by: actor?.subject, detail }))).toEqual([
      { action: 'exclusion.ordered', by: 'operator', detail: { codes: 'manual.abuse', until: 'never', note: 'scraping' } },
    ])
  })

  it('keeps the start and the reasons of a standing exclusion', async () => {
    const { policy, clock } = await built()
    await policy.offence(offence('scan.php', '203.0.113.7'))
    clock.now += HOUR
    const ordered = await policy.exclude({ range: '203.0.113.7/32', codes: ['manual.abuse'], forMs: undefined, note: null }, OPERATOR)
    expect({ since: ordered.since, codes: ordered.reasons.map((cause) => cause.code) }).toEqual({
      since: START,
      codes: ['scan.php', 'manual.abuse'],
    })
  })

  it('lifts an exclusion and records it', async () => {
    const { policy, ledger, audit } = await built()
    await policy.offence(offence('scan.php'))
    const lifted = await policy.lift({ range: '203.0.113.7/32', codes: ['lift.mistake'], note: 'our probe' }, OPERATOR)
    expect({ lifted, held: ledger.exclusion('203.0.113.7/32'), recorded: (await audit.read(TENANT)).data[0]?.detail }).toEqual({
      lifted: true,
      held: null,
      recorded: { code: 'lift.mistake', note: 'our probe' },
    })
  })

  it('lifts nothing it does not hold', async () => {
    const { policy } = await built()
    expect(await policy.lift({ range: '203.0.113.7/32', codes: ['lift.mistake'], note: null }, OPERATOR)).toBe(false)
  })

  it('adds a reason to a standing allowance', async () => {
    const { policy } = await built()
    await policy.allow({ range: '203.0.113.0/24', codes: ['allow.ci'], note: 'runners' }, OPERATOR)
    const allowance = await policy.allow({ range: '203.0.113.0/24', codes: ['allow.partner'], note: null }, OPERATOR)
    expect(allowance.reasons.map((cause) => cause.code)).toEqual(['allow.ci', 'allow.partner'])
  })

  it('withdraws an allowance', async () => {
    const { policy, ledger } = await built()
    await policy.allow({ range: '203.0.113.0/24', codes: ['allow.ci'], note: null }, OPERATOR)
    expect([
      await policy.disallow({ range: '203.0.113.0/24', codes: ['lift.resolved'], note: 'moved' }, OPERATOR),
      ledger.allowance('203.0.113.0/24'),
    ]).toEqual([true, null])
  })

  it('withdraws nothing it does not hold', async () => {
    const { policy } = await built()
    expect(await policy.disallow({ range: '203.0.113.0/24', codes: ['lift.resolved'], note: null }, OPERATOR)).toBe(false)
  })

  it('records a withdrawal without a note', async () => {
    const { policy, audit } = await built()
    await policy.allow({ range: '203.0.113.0/24', codes: ['allow.ci'], note: null }, OPERATOR)
    await policy.disallow({ range: '203.0.113.0/24', codes: ['lift.resolved'], note: null }, OPERATOR)
    expect((await audit.read(TENANT)).data.map((record) => record.detail)).toEqual([{ code: 'lift.resolved' }, { codes: 'allow.ci' }])
  })

  it('records a lift without a note', async () => {
    const { policy, audit } = await built()
    await policy.offence(offence('scan.php'))
    await policy.lift({ range: '203.0.113.7/32', codes: ['lift.mistake'], note: null }, OPERATOR)
    expect((await audit.read(TENANT)).data[0]?.detail).toEqual({ code: 'lift.mistake' })
  })
})

describe('createPolicy: expiry', () => {
  it('removes the exclusions whose window has ended and counts them', async () => {
    const { policy, ledger, clock } = await built()
    await policy.offence(offence('scan.config-file'))
    await policy.offence(offence('scan.php', '203.0.113.8'))
    clock.now += 8 * DAY
    expect([await policy.expire(), ledger.exclusions().map((held) => held.range)]).toEqual([1, ['203.0.113.8/32']])
  })

  it('records an expiry under lift.expired', async () => {
    const { policy, audit, clock } = await built()
    await policy.offence(offence('scan.config-file'))
    clock.now += 8 * DAY
    await policy.expire()
    expect((await audit.read(TENANT)).data[0]?.detail).toEqual({ code: 'lift.expired', codes: 'scan.config-file' })
  })
})
