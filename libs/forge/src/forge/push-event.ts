import { createHmac, timingSafeEqual } from 'node:crypto'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { hasOwn, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A person who signed in to the instance and pushed the change. */
export interface PushEventPerson {
  /** Always `person`. */
  readonly kind: 'person'
  /** Their profile id, 32 lower-case hexadecimal characters. */
  readonly profile: string
  /** Their display name, or null when the sign-in gave none. */
  readonly name: string | null
}

/** The repository's pull mirror, which brought the change in. */
export interface PushEventMirror {
  /** Always `mirror`. */
  readonly kind: 'mirror'
  /** Always `pull`. */
  readonly name: 'pull'
}

/** A change no push recorded, found afterwards. */
export interface PushEventUnknown {
  /** Always `unknown`. */
  readonly kind: 'unknown'
}

/** Who made a change a push event reports. */
export type PushEventPusher = PushEventPerson | PushEventMirror | PushEventUnknown

/** The repository a push event is about. */
export interface PushEventRepository {
  /** Its immutable id, 32 lower-case hexadecimal characters; a path can be reused after a deletion, an id never is. */
  readonly id: string
  /** Its path on the instance, `<namespace>/<name>`. */
  readonly path: string
  /** The address of its page. */
  readonly url: string
}

/** What a Forge instance posts to a webhook when a branch or a tag changes: one event per ref. */
export interface PushEvent {
  /** Always 1. */
  readonly schema: 1
  /** `push` for a branch, under `refs/heads/`, `tag` for a tag, under `refs/tags/`. */
  readonly event: 'push' | 'tag'
  /** A version 4 UUID, the same on every attempt to deliver this event, by which a receiver de-duplicates. */
  readonly delivery: string
  /** The repository. */
  readonly repository: PushEventRepository
  /** The ref's full name. */
  readonly ref: string
  /** The ref's object id before the change, all zeros when it was created; 40 or 64 lower-case hexadecimal characters, as the repository's hash is. */
  readonly before: string
  /** The ref's object id after the change, all zeros when it was deleted; the same length as `before`. */
  readonly after: string
  /** Who made the change. */
  readonly pusher: PushEventPusher
  /** When the instance recorded the change, in milliseconds since the epoch. */
  readonly at: number
}

// note: The prefix of each value of the signature header, as GitHub writes its own.
const SIGNATURE_PREFIX = 'sha256='
// note: What separates two values of the signature header, which holds two while a secret is being rotated.
const SIGNATURE_SEPARATOR = ', '

const HEX_ID = /^[0-9a-f]{32}$/
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const PATH = /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9._-]{0,99}$/
const SIGNATURE = /^sha256=[0-9a-f]{64}$/

/**
 * Tells whether a value is an object whose members are exactly the names given.
 *
 * @param value - Any value.
 * @param names - The members it must have, and the only ones.
 * @returns `true` for an object with those members and no other.
 */
function hasExactly(value: unknown, names: readonly string[]): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || isArray(value)) return false
  const own = keys(value)
  return own.length === names.length && names.every((name) => hasOwn(value, name))
}

/**
 * Tells whether a text has no control character.
 *
 * @param value - A text.
 * @returns `true` for a text with nothing below U+0020 and nothing from U+007F to U+009F.
 */
function isPlainText(value: string): boolean {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) return false
  }
  return true
}

/**
 * Checks the pusher of an event.
 *
 * @param value - The member `pusher`.
 * @returns `true` for one of the three shapes.
 */
function isPusher(value: unknown): boolean {
  if (hasExactly(value, ['kind', 'profile', 'name'])) {
    return value['kind'] === 'person' && typeof value['profile'] === 'string' && HEX_ID.test(value['profile']) && isName(value['name'])
  }
  if (hasExactly(value, ['kind', 'name'])) return value['kind'] === 'mirror' && value['name'] === 'pull'
  return hasExactly(value, ['kind']) && value['kind'] === 'unknown'
}

/**
 * Checks a person's display name.
 *
 * @param value - The member `name` of a person.
 * @returns `true` for null or a text of 1 to 100 characters with no control character.
 */
function isName(value: unknown): boolean {
  return value === null || (typeof value === 'string' && value.length >= 1 && value.length <= 100 && isPlainText(value))
}

/**
 * Checks the repository of an event.
 *
 * @param value - The member `repository`.
 * @returns `true` for an id, a path and an address of `http:` or `https:`.
 */
function isRepository(value: unknown): boolean {
  return (
    hasExactly(value, ['id', 'path', 'url']) &&
    typeof value['id'] === 'string' &&
    HEX_ID.test(value['id']) &&
    typeof value['path'] === 'string' &&
    PATH.test(value['path']) &&
    typeof value['url'] === 'string' &&
    (value['url'].startsWith('https://') || value['url'].startsWith('http://')) &&
    isPlainText(value['url'])
  )
}

/**
 * Checks the ref of an event against its kind.
 *
 * @param event - The member `event`.
 * @param ref - The member `ref`.
 * @returns `true` for a branch of a `push` or a tag of a `tag`, named with no control character and no space.
 */
function isRef(event: unknown, ref: unknown): boolean {
  if (typeof ref !== 'string' || !isPlainText(ref) || ref.includes(' ')) return false
  const prefix = event === 'push' ? 'refs/heads/' : 'refs/tags/'
  return ref.length > prefix.length && ref.startsWith(prefix)
}

/**
 * Checks a value a webhook receiver parsed from a delivery's body against the push event Forge writes. Every member is checked, and a
 * member the event does not have refuses it, so a receiver that accepts an event knows exactly what it holds.
 *
 * @param value - The parsed JSON body of a delivery.
 * @returns The event, or `null` for any other value.
 *
 * @example A receiver reads a delivery
 * ```typescript
 * import { checkPushEvent } from '@hyperfrontend/forge/forge'
 *
 * const event = checkPushEvent(JSON.parse(body))
 * if (event !== null && event.event === 'push') {
 *   startRun({ commit: event.after, ref: event.ref })
 * }
 * ```
 */
export function checkPushEvent(value: unknown): PushEvent | null {
  if (!hasExactly(value, ['schema', 'event', 'delivery', 'repository', 'ref', 'before', 'after', 'pusher', 'at'])) return null
  const { event, delivery, before, after, at } = value
  const holds =
    value['schema'] === 1 &&
    (event === 'push' || event === 'tag') &&
    typeof delivery === 'string' &&
    UUID_V4.test(delivery) &&
    isRepository(value['repository']) &&
    isRef(event, value['ref']) &&
    typeof before === 'string' &&
    typeof after === 'string' &&
    OBJECT_ID.test(before) &&
    OBJECT_ID.test(after) &&
    before.length === after.length &&
    isPusher(value['pusher']) &&
    typeof at === 'number' &&
    isSafeInteger(at) &&
    at >= 0
  return holds ? (value as unknown as PushEvent) : null
}

/**
 * Checks the signature of a delivery: the header `X-Forge-Signature-256` holds one or more values `sha256=` and the HMAC-SHA256 of the
 * exact bytes of the body under a secret, in lower-case hexadecimal, separated by a comma and a space. The instance sends two while the
 * hook's secret is being rotated, one under the new value and one under the previous, so the receiver passes a delivery when any value
 * is the body's under the secret it holds. Each comparison takes the same time whatever the value holds.
 *
 * @param body - The body exactly as it arrived: its bytes, or its text decoded as UTF-8.
 * @param header - The value of `X-Forge-Signature-256`, or `undefined` when the request had none.
 * @param secret - The secret the hook was created with.
 * @returns `true` when any value is the body's signature under that secret; `false` when none is, and for a header of another shape.
 *
 * @example A receiver refuses a delivery it cannot verify
 * ```typescript
 * import { verifyPushSignature } from '@hyperfrontend/forge/forge'
 *
 * if (!verifyPushSignature(body, request.headers['x-forge-signature-256'], process.env.FORGE_HOOK_SECRET ?? '')) {
 *   response.statusCode = 401
 * }
 * ```
 */
export function verifyPushSignature(body: string | Uint8Array, header: string | undefined, secret: string): boolean {
  if (header === undefined) return false
  const values = header.split(SIGNATURE_SEPARATOR)
  if (!values.every((value) => SIGNATURE.test(value))) return false
  const expected = createHmac('sha256', secret).update(body).digest()
  let matched = false
  for (const value of values) {
    // why: every value is compared, so the time taken does not say which value matched
    if (timingSafeEqual(expected, Buffer.from(value.slice(SIGNATURE_PREFIX.length), 'hex'))) matched = true
  }
  return matched
}
