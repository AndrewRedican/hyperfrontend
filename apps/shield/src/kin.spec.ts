import type { AddressRange } from '@hyperfrontend/server/shield'
import { parseRange } from '@hyperfrontend/server/shield'
import { memoryMetadataStore } from '@hyperfrontend/server/store'
import { describe, expect, it } from '@hyperfrontend/testing'
import { openKin } from './kin'

const NOW = 1796601600000
const signal = new AbortController().signal

/**
 * Parses ranges a spec writes.
 *
 * @param texts - The ranges as a spec writes them.
 * @returns The parsed ranges.
 */
const ranges = (...texts: string[]): AddressRange[] => texts.map((text) => parseRange(text) as AddressRange)

describe('openKin', () => {
  it('holds an address of a listed range', async () => {
    const kin = await openKin({
      listed: [{ range: '203.0.113.0/24', why: 'the office' }],
      published: null,
      store: memoryMetadataStore(),
      tenant: 't',
      now: () => NOW,
    })
    expect(kin.holds('203.0.113.7')).toBe(true)
  })

  it('leaves out a listed range that does not parse', async () => {
    const kin = await openKin({
      listed: [{ range: 'nonsense', why: 'a slip' }],
      published: null,
      store: memoryMetadataStore(),
      tenant: 't',
      now: () => NOW,
    })
    expect(kin.size).toBe(0)
  })

  it('does not hold an address outside every range', async () => {
    const kin = await openKin({
      listed: [{ range: '203.0.113.0/24', why: 'the office' }],
      published: null,
      store: memoryMetadataStore(),
      tenant: 't',
      now: () => NOW,
    })
    expect(kin.holds('198.51.100.7')).toBe(false)
  })

  it('reads nothing on a refresh without a source', async () => {
    const kin = await openKin({ listed: [], published: null, store: memoryMetadataStore(), tenant: 't', now: () => NOW })
    expect(await kin.refresh(signal)).toBe(0)
  })

  it('holds a published range once refreshed', async () => {
    const kin = await openKin({
      listed: [],
      published: async () => ranges('198.51.100.0/24'),
      store: memoryMetadataStore(),
      tenant: 't',
      now: () => NOW,
    })
    await kin.refresh(signal)
    expect(kin.holds('198.51.100.9')).toBe(true)
  })

  it('counts the published ranges a refresh read', async () => {
    const kin = await openKin({
      listed: [],
      published: async () => ranges('198.51.100.0/24', '2001:db8::/32'),
      store: memoryMetadataStore(),
      tenant: 't',
      now: () => NOW,
    })
    expect(await kin.refresh(signal)).toBe(2)
  })

  it('keeps the published ranges for the next run', async () => {
    const store = memoryMetadataStore()
    const first = await openKin({ listed: [], published: async () => ranges('198.51.100.0/24'), store, tenant: 't', now: () => NOW })
    await first.refresh(signal)
    await first.refresh(signal)
    const next = await openKin({ listed: [], published: null, store, tenant: 't', now: () => NOW })
    expect(next.holds('198.51.100.9')).toBe(true)
  })

  it('holds nothing published from a kept document of another shape', async () => {
    const store = memoryMetadataStore()
    await store.put('t', 'kin', 'published', { ranges: 'nonsense' }, null)
    const kin = await openKin({ listed: [], published: null, store, tenant: 't', now: () => NOW })
    expect(kin.size).toBe(0)
  })
})
