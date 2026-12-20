/* lint-disable workspace/lib-require-jsdoc-example */
import { afterEach } from 'node:test'
import { defineProperty, getOwnPropertyDescriptor } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** How many times a verifier called each of Web Crypto's members it uses. */
export interface SubtleCalls {
  /** Calls of `subtle.sign`. */
  sign: number
  /** Calls of `subtle.importKey`. */
  importKey: number
}

// why: the runtime's own crypto, kept before any spec replaces it, so every replacement is undone
const RUNTIME_CRYPTO = getOwnPropertyDescriptor(globalThis, 'crypto')
const RUNTIME = globalThis.crypto

/**
 * Lets a spec replace `globalThis.crypto` and puts the runtime's own back after each test.
 *
 * @returns The function that replaces it for the rest of the test.
 */
export function useCryptoReplacement(): (value: unknown) => void {
  afterEach(() => {
    if (RUNTIME_CRYPTO !== undefined) defineProperty(globalThis, 'crypto', RUNTIME_CRYPTO)
  })
  return (value) => {
    defineProperty(globalThis, 'crypto', { value, configurable: true, writable: true, enumerable: false })
  }
}

/**
 * A Web Crypto that passes every call to the runtime's own and counts the calls of `sign` and `importKey`.
 *
 * @param calls - Where the counts are kept.
 * @returns The stand-in for `globalThis.crypto`.
 */
export function recordingCrypto(calls: SubtleCalls): Crypto {
  const subtle = {
    sign: (algorithm: AlgorithmIdentifier, key: CryptoKey, data: BufferSource) => {
      calls.sign += 1
      return RUNTIME.subtle.sign(algorithm, key, data)
    },
    importKey: (format: 'raw', keyData: BufferSource, algorithm: HmacImportParams, extractable: boolean, usages: KeyUsage[]) => {
      calls.importKey += 1
      return RUNTIME.subtle.importKey(format, keyData, algorithm, extractable, usages)
    },
  }
  return { subtle, getRandomValues: (array: Uint8Array<ArrayBuffer>) => RUNTIME.getRandomValues(array) } as unknown as Crypto
}
