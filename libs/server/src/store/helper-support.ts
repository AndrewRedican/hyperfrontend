import { copyBytes, tenantProblem } from './rules'

/**
 * Checks that what a helper was handed as its store answers to the operations the helper calls.
 *
 * @param store - What the helper was given as its key-value store, which no compiler need have seen.
 * @param members - The operations the helper calls.
 * @returns The sentence that names the operations, or `null` for an object or a function that carries each of them as a function.
 *
 * @example A store that lacks the compare-and-set a lease is built on
 * ```typescript
 * storeProblem({ get: async () => null }, ['compareAndSet']) // '"store" must be a key-value store with "compareAndSet".'
 * storeProblem(memoryKeyValueStore(), ['get', 'compareAndSet']) // null
 * ```
 */
export function storeProblem(store: unknown, members: readonly string[]): string | null {
  const carriesAll =
    (typeof store === 'object' || typeof store === 'function') &&
    store !== null &&
    members.every((member) => typeof (store as Record<string, unknown>)[member] === 'function')
  return carriesAll ? null : `"store" must be a key-value store with ${members.map((member) => `"${member}"`).join(', ')}.`
}

/**
 * Checks the tenant a helper is bound to at construction.
 *
 * @param tenant - What the helper was given as its tenant.
 * @returns The sentence that states the rule of a tenant, or `null` for a tenant inside it. The sentence never holds the value.
 *
 * @example A tenant with a space in it
 * ```typescript
 * tenantOptionProblem('my service') // '"tenant" must be 1 to 128 characters from "!" to "~".'
 * tenantOptionProblem('my-service') // null
 * ```
 */
export function tenantOptionProblem(tenant: unknown): string | null {
  return tenantProblem(tenant) === null ? null : '"tenant" must be 1 to 128 characters from "!" to "~".'
}

/**
 * Encodes text a helper keeps in a key-value store, one byte per character.
 * It is for text held to characters below U+0100, which every text a helper writes is: a holder, a time in decimal, a bucket's state, a checked value.
 *
 * @param text - The text to encode.
 * @returns The bytes, one per character, on a buffer of their own.
 *
 * @example The value of a lease
 * ```typescript
 * textBytes('worker-a') // the eight bytes 77 6f 72 6b 65 72 2d 61
 * ```
 */
export function textBytes(text: string): Uint8Array {
  return copyBytes(Buffer.from(text, 'latin1'))
}

/**
 * Decodes bytes read from a key-value store, one character per byte, so that no byte is lost or merged
 * and a pattern over the text judges every byte that was stored.
 *
 * @param bytes - The bytes of an entry.
 * @returns Text of as many characters as there are bytes, each from U+0000 to U+00FF.
 *
 * @example Reading a time a schedule recorded
 * ```typescript
 * bytesText(Buffer.from('1700000000000')) // '1700000000000'
 * bytesText(new Uint8Array([0xff])) // 'ÿ', which no pattern of digits accepts
 * ```
 */
export function bytesText(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('latin1')
}
