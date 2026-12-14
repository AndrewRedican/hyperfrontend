import type { ServiceEvent } from '@hyperfrontend/server'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import type { Budgets, EgressSubject } from './egress'
import { memoryKeyValueStore } from '@hyperfrontend/server/store'
import { createDeferred, describe, expect, it } from '@hyperfrontend/testing'
import { recordingShield } from './__test-utils__/shield'
import { createEgress } from './egress'

const MIB = 1048576
// note: 2026-12-09 at 12:30 UTC, half an hour before the next hour and eleven and a half before midnight.
const NOON = Date.UTC(2026, 11, 9, 12, 30)

/**
 * Builds a subject.
 *
 * @param address - Its address key.
 * @param repository - Its repository, or `null`.
 * @returns A subject of a GET by that address.
 */
function subject(address = '203.0.113.7/32', repository: string | null = 'r'): EgressSubject {
  return { address, client: '203.0.113.7', repository, method: 'GET', path: '/acme/r/info/refs' }
}

/**
 * Builds budgets with egress on the given store.
 *
 * @param budgets - Each budget, or `null` for off.
 * @param store - The store; a memory one when omitted.
 * @param clock - The hand clock, at half past noon when omitted.
 * @param clock.now - Wall time.
 * @returns The egress, its shield and what it reported.
 */
function build(budgets: Budgets, store: KeyValueStore = memoryKeyValueStore(), clock = { now: NOON }) {
  const shield = recordingShield()
  const events: ServiceEvent[] = []
  const egress = createEgress({ store, tenant: 'forge', budgets, now: () => clock.now, shield, report: (event) => events.push(event) })
  return { egress, shield, events, store, clock }
}

/**
 * Reads the refusal a check answers.
 *
 * @param pending - The check.
 * @returns The status, the code and the Retry-After, or `null` when it passed.
 */
async function refusalOf(pending: Promise<void>): Promise<unknown> {
  return pending.then(
    () => null,
    (error: { status: number; code: string; headers: Record<string, string> }) => [error.status, error.code, error.headers['Retry-After']]
  )
}

describe('createEgress', () => {
  it("refuses an address at its day's budget with 429 until midnight and reports it", async () => {
    const { egress, shield } = build({ address: MIB, repository: null, instance: null })
    await egress.charge(subject(), MIB)
    expect({ refusal: await refusalOf(egress.check(subject())), offences: shield.offences.map((offence) => offence.code) }).toEqual({
      refusal: [429, 'bandwidth-exhausted', `${11.5 * 3600}`],
      offences: ['rate.exceeded'],
    })
  })

  it("refuses a repository at its hour's budget with 503 until the hour", async () => {
    const { egress } = build({ address: null, repository: MIB, instance: null })
    await egress.charge(subject('198.51.100.1/32'), MIB)
    expect(await refusalOf(egress.check(subject()))).toEqual([503, 'repository-egress-budget', '1800'])
  })

  it("refuses everyone at the instance's hour's budget with 503", async () => {
    const { egress } = build({ address: null, repository: null, instance: MIB })
    await egress.charge(subject('198.51.100.1/32', null), MIB)
    expect(await refusalOf(egress.check(subject('192.0.2.1/32', 'other')))).toEqual([503, 'egress-budget', '1800'])
  })

  it('passes below every budget and with every budget off', async () => {
    const on = build({ address: MIB, repository: MIB, instance: MIB })
    const off = build({ address: null, repository: null, instance: null })
    await off.egress.charge(subject(), 10 * MIB)
    expect([await refusalOf(on.egress.check(subject())), await refusalOf(off.egress.check(subject()))]).toEqual([null, null])
  })

  it('opens a new window at the next hour', async () => {
    const { egress, clock } = build({ address: null, repository: MIB, instance: null })
    await egress.charge(subject(), MIB)
    clock.now += 1800000
    expect(await refusalOf(egress.check(subject()))).toBeNull()
  })

  it('writes the changed counts and a second start reads them back within the hour', async () => {
    const store = memoryKeyValueStore()
    const first = build({ address: 2 * MIB, repository: 4 * MIB, instance: 8 * MIB }, store)
    await first.egress.charge(subject(), 3 * MIB)
    await first.egress.flush()
    await first.egress.flush()
    const second = build({ address: 2 * MIB, repository: 3 * MIB, instance: 8 * MIB }, store)
    expect(await refusalOf(second.egress.check(subject()))).toEqual([503, 'repository-egress-budget', '1800'])
  })

  it('lets a past hour’s count go once it is written, and reads the store again for that hour', async () => {
    const store = memoryKeyValueStore()
    const { egress, clock } = build({ address: null, repository: 2 * MIB, instance: null }, store)
    await egress.charge(subject(), MIB)
    clock.now += 3600000
    await egress.flush()
    // how: the store's count of the past hour is raised by hand and the clock set back, so only a count read again from the store refuses
    await store.set('forge', 'egress:repository:2026120912:r', new TextEncoder().encode(`${2 * MIB}`), { ttlMs: 3600000 })
    clock.now -= 3600000
    expect(await refusalOf(egress.check(subject()))).toEqual([503, 'repository-egress-budget', '1800'])
  })

  it('keeps a past hour’s count whose write failed, to write it again', async () => {
    const memory = memoryKeyValueStore()
    let failing = true
    const store: KeyValueStore = { ...memory, set: (...args) => (failing ? Promise.reject(new Error('down')) : memory.set(...args)) }
    const { egress, clock } = build({ address: null, repository: 2 * MIB, instance: null }, store)
    await egress.charge(subject(), MIB)
    clock.now += 3600000
    await egress.flush()
    failing = false
    await egress.flush()
    expect(new TextDecoder().decode((await memory.get('forge', 'egress:repository:2026120912:r'))?.value)).toBe(`${MIB}`)
  })

  it('counts both of two answers that open a window at once', async () => {
    const memory = memoryKeyValueStore()
    const held = createDeferred<void>()
    const store: KeyValueStore = { ...memory, get: async (...args) => held.promise.then(() => memory.get(...args)) }
    const { egress } = build({ address: null, repository: 4 * MIB, instance: null }, store)
    const both = Promise.all([egress.charge(subject(), MIB), egress.charge(subject(), MIB)])
    held.resolve()
    await both
    await egress.flush()
    expect(new TextDecoder().decode((await memory.get('forge', 'egress:repository:2026120912:r'))?.value)).toBe(`${2 * MIB}`)
  })

  it('keeps an address below 1 MiB in memory and stores it once past', async () => {
    const store = memoryKeyValueStore()
    const { egress } = build({ address: 4 * MIB, repository: null, instance: null }, store)
    await egress.charge(subject(), 1000)
    await egress.flush()
    const below = await store.get('forge', 'egress:address:20261209:203.0.113.7/32')
    await egress.charge(subject(), MIB)
    await egress.flush()
    const past = await store.get('forge', 'egress:address:20261209:203.0.113.7/32')
    expect([below, new TextDecoder().decode(past?.value)]).toEqual([null, `${MIB + 1000}`])
  })

  it('adds what the store holds for an address that passes 1 MiB again after a restart', async () => {
    const store = memoryKeyValueStore()
    await store.set('forge', 'egress:address:20261209:203.0.113.7/32', new TextEncoder().encode(`${MIB}`))
    const { egress } = build({ address: 2 * MIB + 10, repository: null, instance: null }, store)
    await egress.charge(subject(), MIB + 20)
    expect(await refusalOf(egress.check(subject()))).toEqual([429, 'bandwidth-exhausted', `${11.5 * 3600}`])
  })

  it('forgets the least recently charged address past 65,536', async () => {
    const { egress } = build({ address: 10, repository: null, instance: null })
    await egress.charge(subject('first'), 10)
    for (let index = 0; index < 65536; index++) await egress.charge(subject(`a${index}`, null), 1)
    expect(await refusalOf(egress.check(subject('first')))).toBeNull()
  })

  it('reports a store that fails a write once per window and keeps counting', async () => {
    const store = { ...memoryKeyValueStore(), set: async () => Promise.reject(new TypeError('down')) } as KeyValueStore
    const { egress, events } = build({ address: null, repository: MIB, instance: null }, store)
    await egress.charge(subject(), MIB)
    await egress.flush()
    await egress.flush()
    expect({
      codes: events.map((event) => event.type === 'failure' && event.code),
      refusal: await refusalOf(egress.check(subject())),
    }).toEqual({
      codes: ['egress-store-failed'],
      refusal: [503, 'repository-egress-budget', '1800'],
    })
  })

  it('reports a failure that is no Error by an unknown name', async () => {
    const store = { ...memoryKeyValueStore(), set: async () => Promise.reject('down') } as KeyValueStore
    const { egress, events } = build({ address: null, repository: null, instance: MIB }, store)
    await egress.charge(subject(), 1)
    await egress.flush()
    expect(events).toEqual([expect.objectContaining({ code: 'egress-store-failed', name: 'unknown' })])
  })

  it('counts from nothing when the store cannot be read', async () => {
    const store = { ...memoryKeyValueStore(), get: async () => Promise.reject(new TypeError('down')) } as KeyValueStore
    const { egress } = build({ address: MIB, repository: MIB, instance: MIB }, store)
    await egress.charge(subject(), 2 * MIB)
    expect(await refusalOf(egress.check(subject()))).toEqual([429, 'bandwidth-exhausted', `${11.5 * 3600}`])
  })

  it("reports this hour's instance count and every budget", async () => {
    const { egress } = build({ address: 1, repository: 2, instance: 3 })
    await egress.charge(subject(), 5)
    expect(egress.status()).toEqual({ instance: { bytes: 5, budget: 3 }, repository: { budget: 2 }, address: { budget: 1 } })
  })

  it('reports no instance count before any answer', () => {
    expect(build({ address: null, repository: null, instance: null }).egress.status()).toEqual({
      instance: { bytes: 0, budget: null },
      repository: { budget: null },
      address: { budget: null },
    })
  })

  it('refuses without a report when there is no shield', async () => {
    const egress = createEgress({
      store: memoryKeyValueStore(),
      tenant: 'forge',
      budgets: { address: 1, repository: null, instance: null },
      now: () => NOON,
      shield: null,
      report: () => undefined,
    })
    await egress.charge(subject(), 1)
    expect(await refusalOf(egress.check(subject()))).toEqual([429, 'bandwidth-exhausted', `${11.5 * 3600}`])
  })
})
