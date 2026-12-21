import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { apply, get } from '@hyperfrontend/immutable-api-utils/built-in-copy/reflect'

// why: a runtime may lack the `crypto` global, or gain it after this module loads, so it is read on each use and its absence is an error with a remedy, never a failed import
const resolveSubtle = (): SubtleCrypto => {
  const webCrypto = globalThis.crypto as Crypto | undefined
  if (webCrypto === undefined) {
    throw createError(
      'Web Crypto is unavailable: this runtime has no `crypto` global. On Node.js import @hyperfrontend/cryptography/node instead.'
    )
  }
  return webCrypto.subtle
}

/**
 * The Web Crypto `SubtleCrypto` interface, resolved from `globalThis.crypto` on
 * every access, so importing this entry never needs the global to exist and a
 * runtime without it fails at the first primitive call with a descriptive error.
 */
export const subtle: SubtleCrypto = /*#__PURE__*/ new Proxy({} as SubtleCrypto, {
  get: (_target, property) => {
    const live = resolveSubtle()
    const member = get(live, property) as unknown
    return typeof member === 'function' ? (...args: unknown[]) => apply(member, live, args) : member
  },
})
