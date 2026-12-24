import type { Reader } from '../environment/readers'
import type { KeyRing } from './types'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { symbolFor } from '@hyperfrontend/immutable-api-utils/built-in-copy/symbol'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { fromBase64Url, toBase64Url } from './encoding'
import { isKeyId } from './options'

/** One entry of a ring as it was read: an id and the bytes of its secret. */
type RingEntry = readonly [id: string, secret: Uint8Array]

// note: What every printing path shows in place of the ring.
const MASK = '[secret]'

// why: Node's inspection looks a custom printer up under this registered symbol, so naming it needs no import of a Node built-in.
const INSPECT = /*#__PURE__*/ symbolFor('nodejs.util.inspect.custom')

// note: The most keys a ring holds: the current one and the ones still being retired.
const MOST_KEYS = 4

// note: The fewest and the most bytes of one secret.
const SHORTEST_SECRET = 32
const LONGEST_SECRET = 64

/**
 * Prints the mask, whatever asked for a printable form.
 *
 * @returns The text shown in place of the ring.
 */
function mask(): string {
  return MASK
}

/**
 * Reads one `id:secret` entry of a ring's text.
 *
 * @param text - The entry, between two commas.
 * @returns The id and the secret's bytes, or `null` for an entry without a colon, with an id outside its grammar, or with a secret that is not canonical base64url of 32 to 64 bytes.
 */
function readEntry(text: string): RingEntry | null {
  const colon = text.indexOf(':')
  const id = text.slice(0, colon === -1 ? 0 : colon)
  const secret = fromBase64Url(text.slice(colon + 1))
  return isKeyId(id) && secret !== null && secret.length >= SHORTEST_SECRET && secret.length <= LONGEST_SECRET ? [id, secret] : null
}

/**
 * Reads the text of a key ring: one to four `id:secret` entries separated by commas, with no id and no secret twice.
 *
 * @param raw - The variable's text.
 * @returns The ring, or `undefined` for any other text.
 */
function readRing(raw: string): KeyRing | undefined {
  const parts = raw.split(',')
  const entries = parts.map(readEntry).filter((entry): entry is RingEntry => entry !== null)
  const distinct = (pick: (entry: RingEntry) => string): boolean => createSet(entries.map(pick)).size === entries.length
  if (
    parts.length > MOST_KEYS ||
    entries.length !== parts.length ||
    !distinct(([id]) => id) ||
    !distinct(([, secret]) => toBase64Url(secret))
  ) {
    return undefined
  }
  const secrets = createMap(entries)
  return freeze({
    ids: freeze(entries.map(([id]) => id)),
    reveal: (id: string) => {
      const secret = secrets.get(id)
      // why: a copy, so that nothing a caller does to the bytes reaches the ring
      return secret === undefined ? undefined : createUint8Array(secret)
    },
    toString: mask,
    toJSON: mask,
    [INSPECT]: mask,
  })
}

/**
 * Tells whether a value is a secret a ring may hold.
 *
 * @param value - What a ring revealed under one of its ids.
 * @returns `true` for 32 to 64 bytes.
 */
function isRingSecret(value: unknown): value is Uint8Array {
  return value instanceof Uint8Array && value.length >= SHORTEST_SECRET && value.length <= LONGEST_SECRET
}

/**
 * Tells whether a value is a key ring: one to four distinct key ids, current first, and a `reveal` function that gives 32 to 64 bytes under every one of them, no secret under two ids.
 * It is the rule {@link asKeyRing} reads a text by, held against the ring itself, so a ring a service builds by hand, over a key service or a file, cannot seal under a secret the reader would refuse.
 * `reveal` is called once per id, as a method of the ring. A ring that throws while it is read is no ring.
 *
 * @param value - What an option was given as, which no compiler need have seen.
 * @returns `true` for a ring read by {@link asKeyRing}, and for any object that holds to the same rule.
 *
 * @example Checking the `keys` option of a constructor
 * ```typescript
 * isKeyRing(asKeyRing().read(text)) // true for a well-formed text
 * isKeyRing('k1:c2VjcmV0') // false: the text of a ring is not a ring
 * isKeyRing({ ids: ['k1'], reveal: () => new TextEncoder().encode('a passphrase') }) // false: 12 bytes are no secret of a ring
 * ```
 */
export function isKeyRing(value: unknown): value is KeyRing {
  try {
    const ring = value as KeyRing
    const { ids } = ring
    if (
      !isArray(ids) ||
      ids.length < 1 ||
      ids.length > MOST_KEYS ||
      !ids.every(isKeyId) ||
      createSet(ids).size !== ids.length ||
      typeof ring.reveal !== 'function'
    ) {
      return false
    }
    const secrets: unknown[] = ids.map((id) => ring.reveal(id))
    return secrets.every(isRingSecret) && createSet(secrets.map(toBase64Url)).size === secrets.length
  } catch {
    // why: a value that cannot be read is no ring, and its error is not the caller's to read
    return false
  }
}

/**
 * Lists what is wrong with an option that must be a key ring. The one line says the whole rule and holds nothing of the ring: no id and no byte of a secret.
 *
 * @param option - The option in the words a caller wrote it.
 * @param value - What the option was given as.
 * @returns No line for a key ring, else the one line that names the option.
 *
 * @example Refusing a ring built over a passphrase
 * ```typescript
 * keyRingProblems('keys', asKeyRing().read(text)) // [] for a well-formed text
 * keyRingProblems('keys', { ids: ['k1'], reveal: () => new TextEncoder().encode('a passphrase') })
 * // ['"keys" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.']
 * ```
 */
export function keyRingProblems(option: string, value: unknown): string[] {
  return isKeyRing(value)
    ? []
    : [`"${option}" must be a key ring, as asKeyRing() reads one: one to four ids, each with a secret of its own of 32 to 64 bytes.`]
}

/**
 * Reads a key ring from one environment variable: one to four entries separated by a comma, each `<id>:<secret>`, with no whitespace anywhere.
 * An id is `[a-z0-9][a-z0-9-]{0,15}`; a secret is canonical base64url of 32 to 64 random bytes; no id and no secret occurs twice.
 * The first entry is the current key: new values are sealed under it, and every entry opens. Add a new key anywhere but first, deploy, and only then move it first.
 * Replacing a key therefore takes three deploys, because a deploy replaces replicas one at a time and a key that one replica seals under and another does not hold signs people out:
 * the new entry is added anywhere but first and deployed everywhere, where nothing is sealed under it yet and every replica can open it; it is moved first and deployed,
 * and cookies under the old key are sealed again at their next request; the old entry is removed once the absolute lifetime of a session has passed since the second deploy was complete.
 * The reader is marked as a secret, so a declaration that gives it a fallback is refused, and the ring prints as `[secret]`.
 *
 * @returns A frozen reader that yields the ring, or `undefined` for a malformed text. It never throws and never quotes its input.
 *
 * @example Declaring the keys sessions are sealed under
 * ```typescript
 * import { defineEnvironment, required } from '@hyperfrontend/server/environment'
 * import { asKeyRing } from '@hyperfrontend/server/identity'
 *
 * const environment = defineEnvironment({ auth: { SESSION_KEYS: required(asKeyRing()) } })
 * // SESSION_KEYS=k2:<43 base64url characters>,k1:<43 base64url characters>
 * // a secret: node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
 * const { SESSION_KEYS } = environment.load(process.env).auth
 * SESSION_KEYS.ids // ['k2', 'k1']
 * String(SESSION_KEYS) // '[secret]'
 * ```
 */
export function asKeyRing(): Reader<KeyRing> {
  return freeze({
    expected: 'a key ring: one to four comma-separated id:secret entries, each secret 32 to 64 random bytes in base64url',
    secret: true,
    read: readRing,
  })
}
