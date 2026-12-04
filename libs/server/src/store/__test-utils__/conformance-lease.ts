import type { Lease } from '../../service/schedule-contract'
import type { KeyValueStore } from '../contract'
import type { ConformanceApi, KeyValueHarness } from './conformance-api'
import { storeLease } from '../lease'
import { withStore } from './conformance-api'

/** Two processes that compete for the leases of one store, and the way to make time pass for it. */
interface Rivals {
  /** The lease as the first process holds it. */
  readonly first: Lease
  /** The lease as the second process holds it, under another holder. */
  readonly second: Lease
  /** The store both leases are kept on. */
  readonly store: KeyValueStore
  /** Makes this much time pass for the store. */
  pass(ms: number): Promise<void>
}

/**
 * Registers the conformance run of a lease kept on a key-value store: one group named `Lease (<label>)` and one case per behaviour the interface promises.
 * It imports no test runner and never touches a clock, so an adapter in another repository runs it as a built-in does.
 * Every case builds two leases with different holders on one fresh store, and every lifetime is a multiple of the harness's unit of time.
 *
 * @param api - The test functions of whoever runs it.
 * @param harness - The implementation under test.
 *
 * @example Running it against a built-in from a spec file
 * ```typescript
 * import { describe, expect, it } from '@hyperfrontend/testing'
 *
 * leaseConformance({ describe, it, expect }, harness)
 * ```
 */
export function leaseConformance(api: ConformanceApi, harness: KeyValueHarness): void {
  const unit = harness.unitMs
  // note: A lease of ten units, so that half of one and one unit past its end are both whole units.
  const ttl = 10 * unit
  const rivals = (name: string, body: (rivals: Rivals) => Promise<void>): void =>
    api.it(name, () =>
      withStore(harness, ({ store, pass }) =>
        body({
          first: storeLease(store, 'acme', { holder: 'replica-a' }),
          second: storeLease(store, 'acme', { holder: 'replica-b' }),
          store,
          pass,
        })
      )
    )

  api.describe(`Lease (${harness.label})`, () => {
    rivals('L-1 acquire of a free lease is true', async ({ first }) => {
      api.expect(await first.acquire('backup', ttl)).toEqual(true)
    })

    rivals('L-2 acquire by a second holder is false', async ({ first, second }) => {
      await first.acquire('backup', ttl)
      api.expect(await second.acquire('backup', ttl)).toEqual(false)
    })

    rivals('L-3 acquire again by the holder is true', async ({ first }) => {
      await first.acquire('backup', ttl)
      api.expect(await first.acquire('backup', ttl)).toEqual(true)
    })

    rivals('L-3 acquire again by the holder extends the lease as a renewal does', async ({ first, second, pass }) => {
      await first.acquire('backup', ttl)
      await pass(5 * unit)
      await first.acquire('backup', ttl)
      await pass(6 * unit)
      api.expect(await second.acquire('backup', ttl)).toEqual(false)
    })

    rivals('L-4 renew by the holder is true, and the lease is still held after its first expiry', async ({ first, second, pass }) => {
      await first.acquire('backup', ttl)
      await pass(5 * unit)
      const renewed = await first.renew('backup', ttl)
      await pass(6 * unit)
      api.expect({ renewed, taken: await second.acquire('backup', ttl) }).toEqual({ renewed: true, taken: false })
    })

    rivals('L-5 renew by another holder is false', async ({ first, second }) => {
      await first.acquire('backup', ttl)
      api.expect(await second.renew('backup', ttl)).toEqual(false)
    })

    rivals('L-5 renew of a lease nobody holds is false', async ({ first }) => {
      api.expect(await first.renew('backup', ttl)).toEqual(false)
    })

    rivals('L-6 renew after the expiry is false', async ({ first, pass }) => {
      await first.acquire('backup', ttl)
      await pass(ttl + unit)
      api.expect(await first.renew('backup', ttl)).toEqual(false)
    })

    rivals('L-7 after release, a second holder acquires', async ({ first, second }) => {
      await first.acquire('backup', ttl)
      await first.release('backup')
      api.expect(await second.acquire('backup', ttl)).toEqual(true)
    })

    rivals('L-7 release resolves with nothing, held or not', async ({ first }) => {
      const free = await first.release('backup')
      await first.acquire('backup', ttl)
      api.expect({ free, held: await first.release('backup') }).toEqual({ free: undefined, held: undefined })
    })

    rivals('L-7 after release, the holder that released no longer renews', async ({ first }) => {
      await first.acquire('backup', ttl)
      await first.release('backup')
      api.expect(await first.renew('backup', ttl)).toEqual(false)
    })

    rivals('L-8 release by another holder leaves the lease: the holder still renews', async ({ first, second }) => {
      await first.acquire('backup', ttl)
      await second.release('backup')
      api.expect(await first.renew('backup', ttl)).toEqual(true)
    })

    rivals('L-9 after the expiry, with no release, a second holder acquires', async ({ first, second, pass }) => {
      await first.acquire('backup', ttl)
      await pass(ttl + unit)
      api.expect(await second.acquire('backup', ttl)).toEqual(true)
    })

    rivals('L-10 a first holder that woke up late releases nothing of its successor', async ({ first, second, pass }) => {
      await first.acquire('backup', ttl)
      await pass(ttl + unit)
      await second.acquire('backup', ttl)
      await first.release('backup')
      api.expect({ successor: await second.renew('backup', ttl), late: await first.acquire('backup', ttl) }).toEqual({
        successor: true,
        late: false,
      })
    })

    rivals('L-11 leases of two names do not meet', async ({ first, second }) => {
      await first.acquire('backup', ttl)
      api.expect({ other: await second.acquire('report', ttl), same: await second.acquire('backup', ttl) }).toEqual({
        other: true,
        same: false,
      })
    })

    rivals('L-12 leases of one name in two tenants do not meet', async ({ first, store }) => {
      await first.acquire('backup', ttl)
      const elsewhere = storeLease(store, 'globex', { holder: 'replica-b' })
      api.expect({ taken: await elsewhere.acquire('backup', ttl), kept: await first.renew('backup', ttl) }).toEqual({
        taken: true,
        kept: true,
      })
    })

    rivals('a lease is the entry lease/<name> of the tenant, whose value is the holder', async ({ first, store }) => {
      await first.acquire('backup', ttl)
      const entry = await store.get('acme', 'lease/backup')
      api.expect(entry === null ? null : Buffer.from(entry.value).toString('latin1')).toEqual('replica-a')
    })
  })
}
