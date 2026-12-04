import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTextDecoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze, keys, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

// note: The URL-safe alphabet of base64, which is written without padding.
const BASE64URL = /^[A-Za-z0-9_-]*$/

// note: The standard alphabet of base64 with its padding, as a Basic credential is written.
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/**
 * Writes bytes as base64url without padding.
 *
 * @param bytes - The bytes to write.
 * @returns The one canonical text for those bytes.
 *
 * @example Writing a random id
 * ```typescript
 * toBase64Url(new Uint8Array([251, 255])) // '-_8'
 * ```
 */
export function toBase64Url(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64url')
}

/**
 * Reads canonical base64url: the URL-safe alphabet, no padding, a length that is not 1 modulo 4, and a text equal to the re-encoding of its own decoding.
 * The platform's decoder alone accepts almost anything, and two spellings of one value would give one token or one cookie two texts.
 *
 * @param text - The value offered as base64url, which no compiler need have seen.
 * @returns The bytes, or `null` for a value that is no string or is not canonical. An empty text gives no bytes.
 *
 * @example Refusing a second spelling of the same bytes
 * ```typescript
 * fromBase64Url('-_8') // <fb ff>
 * fromBase64Url('-_9') // null: the last character carries bits no byte takes
 * fromBase64Url('-_8=') // null
 * ```
 */
export function fromBase64Url(text: unknown): Uint8Array | null {
  if (typeof text !== 'string' || !BASE64URL.test(text)) {
    return null
  }
  const bytes = Buffer.from(text, 'base64url')
  return bytes.toString('base64url') === text ? bytes : null
}

/**
 * Reads strict standard base64, as the credentials of `Authorization: Basic` are written: the standard alphabet with padding,
 * a length that is a multiple of 4, and a text equal to the re-encoding of its own decoding.
 *
 * @param text - The text offered as base64.
 * @returns The bytes, or `null` for a text that is not canonical.
 *
 * @example Reading a Basic credential
 * ```typescript
 * fromBase64('Z2l0OnRva2Vu') // the bytes of 'git:token'
 * fromBase64('Z2l0OnRva2Vu-') // null: the URL alphabet
 * fromBase64('Zg') // null: the padding is missing
 * ```
 */
export function fromBase64(text: string): Uint8Array | null {
  if (!BASE64.test(text) || text.length % 4 !== 0) {
    return null
  }
  const bytes = Buffer.from(text, 'base64')
  return bytes.toString('base64') === text ? bytes : null
}

/**
 * Writes a text as UTF-8 bytes.
 *
 * @param text - The text to write.
 * @returns The bytes, which for an ASCII text are its characters.
 *
 * @example Taking the bytes a signature covers
 * ```typescript
 * utf8Bytes('eyJhbGciOiJFUzI1NiJ9.e30') // the 24 ASCII bytes of the signing input
 * ```
 */
export function utf8Bytes(text: string): Uint8Array {
  return Buffer.from(text, 'utf8')
}

/**
 * Decodes bytes as strict UTF-8: a byte no UTF-8 text holds is refused, never replaced. A leading byte order mark is dropped, as the platform's decoder does.
 *
 * @param bytes - The bytes to decode.
 * @returns The text, or `null` for bytes that are not UTF-8.
 *
 * @example Refusing a byte no UTF-8 text holds
 * ```typescript
 * decodeUtf8(new Uint8Array([0x6f, 0x6b])) // 'ok'
 * decodeUtf8(new Uint8Array([0xff])) // null
 * ```
 */
export function decodeUtf8(bytes: Uint8Array): string | null {
  try {
    return createTextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/**
 * Parses a text as a JSON object with the platform's parser, so of two members with one name the last wins.
 *
 * @param text - The text to parse.
 * @returns The object, or `null` for a text that does not parse, an array, a scalar or `null`.
 *
 * @example Telling an object from every other JSON value
 * ```typescript
 * parseJsonObject('{"alg":"ES256"}') // { alg: 'ES256' }
 * parseJsonObject('["ES256"]') // null
 * parseJsonObject('{"alg":') // null
 * ```
 */
export function parseJsonObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = parse(text)
    return typeof value === 'object' && value !== null && !isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    // why: the parser's error quotes the text it was given, which may be a token or a provider's answer
    return null
  }
}

/**
 * Reads bytes as a JSON object: strict UTF-8, then the parse of {@link parseJsonObject}.
 *
 * @param bytes - The bytes of a decoded segment, a payload or a provider's answer.
 * @returns The object, or `null` for bytes that are not UTF-8 or a text that is no JSON object.
 *
 * @example Reading the header of a token
 * ```typescript
 * readJsonObject(fromBase64Url('eyJhbGciOiJFUzI1NiJ9') as Uint8Array) // { alg: 'ES256' }
 * readJsonObject(new Uint8Array([0xff])) // null
 * ```
 */
export function readJsonObject(bytes: Uint8Array): Record<string, unknown> | null {
  const text = decodeUtf8(bytes)
  return text === null ? null : parseJsonObject(text)
}

/**
 * Tells whether an object's own members are exactly a set of names: none missing and none more, in any order.
 * A sealed or signed payload has fixed members within a format version, so one the list does not name is a refusal and not something to skip.
 *
 * @param value - The object, usually fresh from a parse.
 * @param members - The names the object must have and may have.
 * @returns `true` when the object has each name once and nothing else.
 *
 * @example Refusing a payload with a member too many
 * ```typescript
 * hasExactly({ kind: 'key', id: 'ci', scopes: null }, ['kind', 'id', 'scopes']) // true
 * hasExactly({ kind: 'key', id: 'ci', scopes: null, via: 'k1' }, ['kind', 'id', 'scopes']) // false
 * hasExactly({ kind: 'key', id: 'ci' }, ['kind', 'id', 'scopes']) // false
 * ```
 */
export function hasExactly(value: Record<string, unknown>, members: readonly string[]): boolean {
  const own = keys(value)
  return own.length === members.length && members.every((member) => own.includes(member))
}

/**
 * Freezes a JSON value all the way down: every object and every array in it.
 *
 * @param value - A value fresh from a parse, which nothing else holds.
 * @returns The same value, frozen.
 *
 * @example Freezing the claims handed to a mapping
 * ```typescript
 * const claims = deepFreeze({ sub: 'u-1', groups: ['admin'], address: { country: 'CR' } })
 * Object.isFrozen(claims.groups) // true
 * Object.isFrozen(claims.address) // true
 * ```
 */
export function deepFreeze<Value>(value: Value): Value {
  if (typeof value === 'object' && value !== null) {
    values(value).forEach(deepFreeze)
    freeze(value)
  }
  return value
}

/**
 * Encodes one value as `application/x-www-form-urlencoded` writes it: a space becomes `+`, and everything but letters, digits, `*`, `-`, `.` and `_` a percent escape of its UTF-8 bytes.
 * It is the encoding of a form body's values and of a client's id and secret inside a Basic credential.
 *
 * @param value - The text to encode.
 * @returns The encoded text.
 *
 * @example Encoding a client secret that needs it
 * ```typescript
 * formEncode('a b+c:d') // 'a+b%2Bc%3Ad'
 * formEncode('clé') // 'cl%C3%A9'
 * ```
 */
export function formEncode(value: string): string {
  // how: one pair with an empty name serialises as "=" followed by the encoded value
  return createURLSearchParams([['', value]])
    .toString()
    .slice(1)
}
