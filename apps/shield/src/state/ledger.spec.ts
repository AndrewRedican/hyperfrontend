import type { Exclusion } from '@hyperfrontend/server/shield'
import type { Allowance } from './ledger'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { openLedger } from './ledger'

const TENANT = 'hyperfrontend'
const NOW = 1796601600000

/**
 * Builds an exclusion a spec writes.
 *
 * @param range - Its range.
 * @param since - When it began.
 * @param until - When it ends.
 * @returns The exclusion, with one cause.
 */
const exclusion = (range: string, since = NOW, until: number | null = null): Exclusion => ({
  range,
  reasons: [{ code: 'scan.php', at: since, evidence: { method: 'GET', path: '/x.php', service: 'statistics' }, note: null }],
  since,
  until,
})

const ALLOWANCE: Allowance = {
  range: '198.51.100.0/24',
  reasons: [{ code: 'allow.ci', at: NOW, evidence: null, note: 'the runners' }],
  since: NOW,
}

/**
 * Opens a ledger on a fresh memory store, recording what it skipped.
 *
 * @returns The ledger, its store and the skipped ids.
 */
const opened = async () => {
  const store = memoryMetadataStore()
  const skipped: string[] = []
  return { store, skipped, ledger: await openLedger(store, TENANT, (id) => skipped.push(id)) }
}

describe('openLedger', () => {
  it('serves an empty list from an empty store', async () => {
    const { ledger } = await opened()
    expect(ledger.served(NOW).body).toBe('{"schema":1,"exclusions":[]}')
  })

  it('reads back what it wrote, after a restart', async () => {
    const { store, ledger } = await opened()
    await ledger.putExclusion(exclusion('203.0.113.7/32'))
    await ledger.putAllowance(ALLOWANCE)
    const again = await openLedger(store, TENANT, () => undefined)
    expect({ exclusion: again.exclusion('203.0.113.7/32'), allowance: again.allowance('198.51.100.0/24') }).toEqual({
      exclusion: exclusion('203.0.113.7/32'),
      allowance: ALLOWANCE,
    })
  })

  it('reads every page of a large collection', async () => {
    const { store, ledger } = await opened()
    for (let index = 0; index < 201; index += 1) {
      await ledger.putExclusion(exclusion(`11.0.${index >> 8}.${index & 255}/32`))
    }
    expect((await openLedger(store, TENANT, () => undefined)).size).toBe(201)
  })

  it('skips documents that do not read, and documents whose value names another range', async () => {
    const { store } = await opened()
    await store.put(TENANT, 'exclusions', 'nonsense', 'text', null)
    await store.put(TENANT, 'exclusions', '203.0.113.7/32', exclusion('203.0.113.8/32') as never, null)
    await store.put(TENANT, 'allowances', '198.51.100.0/24', { range: '198.51.100.0/24' }, null)
    const skipped: string[] = []
    await openLedger(store, TENANT, (id) => skipped.push(id))
    expect(skipped).toEqual(['203.0.113.7/32', 'nonsense', '198.51.100.0/24'])
  })

  it('answers no exclusion and no allowance for a range it does not hold', async () => {
    const { ledger } = await opened()
    expect({ exclusion: ledger.exclusion('203.0.113.7/32'), allowance: ledger.allowance('203.0.113.7/32') }).toEqual({
      exclusion: null,
      allowance: null,
    })
  })

  it('finds the allowance whose range holds an address', async () => {
    const { ledger } = await opened()
    await ledger.putAllowance(ALLOWANCE)
    expect(ledger.allowanceOf('198.51.100.9')?.range).toBe('198.51.100.0/24')
  })

  it('finds no allowance for an address outside every allowance', async () => {
    const { ledger } = await opened()
    await ledger.putAllowance(ALLOWANCE)
    expect(ledger.allowanceOf('203.0.113.9')).toBeNull()
  })

  it('lists the allowances', async () => {
    const { ledger } = await opened()
    await ledger.putAllowance(ALLOWANCE)
    expect(ledger.allowances()).toEqual([ALLOWANCE])
  })

  it('lists the exclusions newest first', async () => {
    const { ledger } = await opened()
    await ledger.putExclusion(exclusion('203.0.113.7/32', NOW))
    await ledger.putExclusion(exclusion('203.0.113.8/32', NOW + 1))
    expect(ledger.exclusions().map((held) => held.range)).toEqual(['203.0.113.8/32', '203.0.113.7/32'])
  })

  it('serves only the exclusions in force, ordered by range', async () => {
    const { ledger } = await opened()
    await ledger.putExclusion(exclusion('203.0.113.9/32'))
    await ledger.putExclusion(exclusion('203.0.113.7/32'))
    await ledger.putExclusion(exclusion('203.0.113.8/32', NOW, NOW - 1))
    expect((parse(ledger.served(NOW).body) as { exclusions: Exclusion[] }).exclusions.map((held) => held.range)).toEqual([
      '203.0.113.7/32',
      '203.0.113.9/32',
    ])
  })

  it('serves the same list until something changes', async () => {
    const { ledger } = await opened()
    await ledger.putExclusion(exclusion('203.0.113.7/32'))
    expect(ledger.served(NOW)).toBe(ledger.served(NOW + 1))
  })

  it('serves a new list after a change', async () => {
    const { ledger } = await opened()
    const before = ledger.served(NOW)
    await ledger.putExclusion(exclusion('203.0.113.7/32'))
    expect(ledger.served(NOW).etag).not.toBe(before.etag)
  })

  it('serves a new list once one of its exclusions ends', async () => {
    const { ledger } = await opened()
    await ledger.putExclusion(exclusion('203.0.113.7/32', NOW, NOW + 1000))
    const before = ledger.served(NOW)
    expect(ledger.served(NOW + 1000).etag).not.toBe(before.etag)
  })

  it('removes an exclusion from the store', async () => {
    const { store, ledger } = await opened()
    await ledger.putExclusion(exclusion('203.0.113.7/32'))
    await ledger.removeExclusion('203.0.113.7/32')
    expect(await store.get(TENANT, 'exclusions', '203.0.113.7/32')).toBeNull()
  })

  it('removes an allowance from the store', async () => {
    const { store, ledger } = await opened()
    await ledger.putAllowance(ALLOWANCE)
    await ledger.removeAllowance(ALLOWANCE.range)
    expect(await store.get(TENANT, 'allowances', ALLOWANCE.range)).toBeNull()
  })

  it('refuses to overwrite a document that changed under it', async () => {
    const { store, ledger } = await opened()
    await ledger.putExclusion(exclusion('203.0.113.7/32'))
    const held = await store.get(TENANT, 'exclusions', '203.0.113.7/32')
    await store.put(TENANT, 'exclusions', '203.0.113.7/32', exclusion('203.0.113.7/32', NOW + 5) as never, held?.version ?? null)
    await expect(ledger.putExclusion(exclusion('203.0.113.7/32', NOW + 9))).rejects.toThrow('changed under the shield')
  })
})
