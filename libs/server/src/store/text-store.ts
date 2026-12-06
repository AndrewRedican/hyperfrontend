import type { KeyValueStore, KeyValueWriteOptions, TextStore } from './contract'
import type { ArgumentProblem } from './rules'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuseOptions } from '../service/option-checks'
import { refuse } from './built-in-support'
import { bytesText, storeProblem, tenantOptionProblem, textBytes } from './helper-support'

// note: Every character from U+0020 to U+007E, which is one byte in every encoding a store may keep text in.
const PLAIN_TEXT = /^[ -~]*$/

/**
 * Checks text on its way into the store.
 *
 * @param text - A value to write or to compare with.
 * @returns `store-argument-invalid` for anything but a string of characters from U+0020 to U+007E, else `null`.
 */
function textProblem(text: unknown): ArgumentProblem {
  return typeof text === 'string' && PLAIN_TEXT.test(text) ? null : 'store-argument-invalid'
}

/**
 * Binds one tenant to a key-value store and reads its values as short text, which is the shape the identity entry takes as its store:
 * a service hands the result to its sessions, its identity provider and its forwarded principals.
 *
 * A value is text whose every character is from U+0020 to U+007E, one byte each, within the store's bound on a value. Any other value,
 * and any other text to compare with, rejects with `store-argument-invalid`, so that no text depends on how a store encodes a character outside that range.
 * Stored bytes outside the range reject the read that met them with `store-value-invalid`. Each of the three members is one operation of the store,
 * the options of a write are passed through as they are, so a member the store does not know is the store's to reject, and a rejection of the store is passed on as it is.
 *
 * The tenant is the service's own constant: what the identity entry keeps (revocation markers, single-use marks) is the service's state and no tenant's.
 *
 * @param store - The store that holds the entries.
 * @param tenant - The tenant every entry is kept under.
 * @returns The three members, frozen.
 * @throws {TypeError} `Invalid tenantTextStore options:` and one line per problem: a store without `get`, `set` and `compareAndSet`, a tenant outside its rule.
 *
 * @example Sessions that can be revoked
 * ```typescript
 * import { asKeyRing, createSessions } from '@hyperfrontend/server/identity'
 * import { memoryKeyValueStore, tenantTextStore } from '@hyperfrontend/server/store'
 *
 * const keys = asKeyRing().read(process.env['SESSION_KEYS'] ?? '')
 * if (keys === undefined) throw new Error('SESSION_KEYS is not a key ring.')
 * const sessions = createSessions({ keys, store: tenantTextStore(memoryKeyValueStore(), 'my-service') })
 * ```
 *
 * @example A mark only one caller sets
 * ```typescript
 * import { memoryKeyValueStore, tenantTextStore } from '@hyperfrontend/server/store'
 *
 * const marks = tenantTextStore(memoryKeyValueStore(), 'my-service')
 * await marks.compareAndSet('invite:41c2', null, 'used', { ttlMs: 86400000 }) // true
 * await marks.compareAndSet('invite:41c2', null, 'used', { ttlMs: 86400000 }) // false
 * await marks.get('invite:41c2') // 'used'
 * ```
 */
export function tenantTextStore(store: KeyValueStore, tenant: string): TextStore {
  refuseOptions('tenantTextStore', [storeProblem(store, ['get', 'set', 'compareAndSet']), tenantOptionProblem(tenant)])
  const bytesOf = (text: string | null): Uint8Array | null => (text === null ? null : textBytes(text))
  return freeze({
    get: async (key: string) => {
      const entry = await store.get(tenant, key)
      if (entry === null) {
        return null
      }
      const text = bytesText(entry.value)
      refuse(PLAIN_TEXT.test(text) ? null : 'store-value-invalid')
      return text
    },
    set: async (key: string, value: string, options?: KeyValueWriteOptions) => {
      refuse(textProblem(value))
      await store.set(tenant, key, textBytes(value), options)
    },
    compareAndSet: async (key: string, expected: string | null, next: string | null, options?: KeyValueWriteOptions) => {
      refuse(expected === null ? null : textProblem(expected), next === null ? null : textProblem(next))
      return store.compareAndSet(tenant, key, bytesOf(expected), bytesOf(next), options)
    },
  })
}
