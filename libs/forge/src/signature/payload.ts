/* lint-disable workspace/lib-require-jsdoc-example */
import type { CiRun, HostJob } from '../ci-host'
import type {
  WebhookBody,
  WebhookEvent,
  WebhookEventBase,
  WebhookEventType,
  WebhookKind,
  WebhookReading,
  WebhookRefEvent,
  WebhookRepository,
  WebhookRun,
  WebhookRunEvent,
} from '../webhook'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { btoa, createTextDecoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, hasOwn } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { fromCharCode } from '@hyperfrontend/immutable-api-utils/built-in-copy/string'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { bodyBytesOf, webCrypto } from './digest'

/** A parsed body: a JSON object. */
export type PayloadObject = Readonly<Record<string, unknown>>

/** The path of a member below the body, one name per step. */
export type MemberPath = readonly string[]

/** Reads the members of one body in order, and keeps the first that failed. */
export interface PayloadReader {
  /** The JSON Pointer of the first member that failed, or null while none has. */
  failed(): string | null
  /**
   * Reads a member and checks it. A failure is kept only where none was before, so the first is the one named.
   *
   * @param path - Where the member is.
   * @param holds - What the member must be; it is `undefined` where the body lacks it.
   * @returns The member, whether it held or not.
   */
  member(path: MemberPath, holds: (value: unknown) => boolean): unknown
}

/** Where a host's ref event keeps what is read. */
export interface RefPaths {
  /** The repository's path. */
  readonly path: MemberPath
  /** The address of the repository's page. */
  readonly url: MemberPath
}

/** Where a host's run event keeps what is read, and how its state is read. */
export interface RunPaths extends RefPaths {
  /** The run's id. */
  readonly id: MemberPath
  /** The name of the run's pipeline definition. */
  readonly name: MemberPath
  /** The address of the run's page. */
  readonly runUrl: MemberPath
  /** The commit. */
  readonly commit: MemberPath
  /** The ref's short name, or what the host names in its place. */
  readonly refName: MemberPath
  /** The name of what started the run. */
  readonly trigger: MemberPath
  /** What a name of what started a run is to a pipeline. */
  triggerOf(name: string | null): CiRun['trigger']
  /** Reads the run's state and outcome from the body, checking the members it reads. */
  stateOf(reader: PayloadReader): RunState
}

/** How far a run is, and how it ended. */
export interface RunState {
  /** How far it is. */
  readonly state: HostJob['state']
  /** How it ended; null until it ended. */
  readonly outcome: HostJob['outcome']
}

/** What a host's reader hands the reading of a delivery it verified. */
export interface DeliveryHost {
  /** The host. */
  readonly kind: WebhookKind
  /** The value of the header the host names events in, as `headerOf` answered it. */
  readonly name: string | null | undefined
  /** What the delivery is about, by that header. */
  readonly type: WebhookEventType
  /** The delivery's key, from the headers or the body's bytes alone. */
  key(bytes: Uint8Array<ArrayBuffer>): Promise<string>
  /** Checks the agreement of the header and the body, then reads the members, in the order of the host's table. */
  read(reader: PayloadReader): EventBody
}

/** The members of an event read from a body, without what every event says. */
export type EventBody = Omit<WebhookRefEvent, keyof WebhookEventBase> | Omit<WebhookRunEvent, keyof WebhookEventBase>

// note: The two prefixes a ref's full name has in an event: a branch's and a tag's.
const REF_PREFIXES: readonly string[] = ['refs/heads/', 'refs/tags/']

// note: An object id of SHA-1 or of SHA-256, in lower-case hexadecimal.
const OBJECT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

// note: The length of a SHA-256 in base64url without padding.
const DIGEST_LENGTH = 43

// note: What a delivery key is made of, as a GitLab message id is.
const DELIVERY_KEY = /^[A-Za-z0-9_-]{1,255}$/

/** The answer to a delivery the host's verifier refused. */
export const SIGNATURE_REFUSED: WebhookReading = /*#__PURE__*/ freeze({ event: null, problem: 'signature', member: null })

/** The answer to a delivery whose body is no JSON object. */
export const BODY_REFUSED: WebhookReading = /*#__PURE__*/ freeze({ event: null, problem: 'body', member: null })

/**
 * Answers an event read.
 *
 * @param event - What the delivery reports, every member read.
 * @returns The reading that holds it.
 */
export function accepted(event: WebhookEvent): WebhookReading {
  return { event, problem: null, member: null }
}

/**
 * Answers a body whose members do not hold.
 *
 * @param member - The pointer of the first member that failed, or null where none applies.
 * @returns The reading.
 */
export function eventRefused(member: string | null): WebhookReading {
  return { event: null, problem: 'event', member }
}

/**
 * Tells whether a value is a plain JSON object: no list and not null.
 *
 * @param value - Any value.
 * @returns `true` for an object.
 */
export function isObject(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * Tells whether a value is a text with at least one character.
 *
 * @param value - Any value.
 * @returns `true` for such a text.
 */
export function isText(value: unknown): boolean {
  return typeof value === 'string' && value !== ''
}

/**
 * Tells whether a value is a text, null, or missing.
 *
 * @param value - Any value.
 * @returns `true` for any of the three.
 */
export function isTextOrNone(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string'
}

/**
 * Reads a text, null or a missing member as a text or null.
 *
 * @param value - A member that held {@link isTextOrNone}, or any value after a failure.
 * @returns The text, or null for null, a missing member, the empty text and anything else.
 */
export function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

/**
 * Decodes a body as UTF-8, refusing any byte sequence that is not, and parses it.
 *
 * @param bytes - The body's bytes.
 * @returns The JSON object, or null for bytes that are not UTF-8, text that is not JSON, and any JSON value but an object.
 */
export function jsonObjectOf(bytes: Uint8Array<ArrayBuffer>): PayloadObject | null {
  let value: unknown
  try {
    value = parse(createTextDecoder('utf-8', { fatal: true }).decode(bytes))
  } catch {
    return null
  }
  return isObject(value) ? (value as PayloadObject) : null
}

/**
 * Writes the JSON Pointer of a member.
 *
 * @param path - Where the member is.
 * @returns The pointer, each name escaped as RFC 6901 asks.
 */
export function pointerOf(path: MemberPath): string {
  return path.map((name) => `/${name.replace(/~/g, '~0').replace(/\//g, '~1')}`).join('')
}

/**
 * Reads the member at a path, through own properties alone, so neither `__proto__` nor an inherited name counts as present.
 *
 * @param root - The body.
 * @param path - Where the member is.
 * @returns The member, or `undefined` where a step is missing or is no object.
 */
export function memberAt(root: PayloadObject, path: MemberPath): unknown {
  let value: unknown = root
  for (const name of path) {
    if (!isObject(value) || !hasOwn(value as object, name)) return undefined
    value = (value as PayloadObject)[name]
  }
  return value
}

/**
 * Builds the reader of one body.
 *
 * @param root - The body.
 * @returns The reader, with no failure yet.
 */
export function payloadReader(root: PayloadObject): PayloadReader {
  let failed: string | null = null
  return {
    failed: () => failed,
    member: (path, holds) => {
      const value = memberAt(root, path)
      if (failed === null && !holds(value)) failed = pointerOf(path)
      return value
    },
  }
}

/**
 * Answers the SHA-256 of a body in base64url without padding: 43 characters.
 *
 * @param bytes - The body exactly as it arrived.
 * @returns 43 characters of `A-Z a-z 0-9 _ -`.
 */
export async function bodyDigestOf(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = createUint8Array(await webCrypto().subtle.digest('SHA-256', bytes))
  let binary = ''
  for (const byte of digest) binary += fromCharCode(byte)
  // why: 32 bytes are 44 characters of base64, the last of them its one padding character
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').slice(0, DIGEST_LENGTH)
}

/**
 * Tells whether a header's value can be a delivery's key.
 *
 * @param value - The header, as `headerOf` answered it.
 * @returns `true` for 1 to 255 of `A-Z a-z 0-9 _ -`.
 */
export function isDeliveryKey(value: string | null | undefined): value is string {
  return typeof value === 'string' && DELIVERY_KEY.test(value)
}

/**
 * Reads the repository an event names.
 *
 * @param reader - The body's reader.
 * @param paths - Where the host keeps the repository's path and page.
 * @returns Its path, and its page or null.
 */
function repositoryOf(reader: PayloadReader, paths: RefPaths): WebhookRepository {
  const path = reader.member(paths.path, isText) as string
  return { path, url: textOrNull(reader.member(paths.url, isTextOrNone)) }
}

/**
 * Reads the members of a ref event, in the order of its table: the repository, `ref`, `before`, `after`.
 *
 * @param reader - The body's reader, after the agreement was checked.
 * @param paths - Where the host keeps the repository.
 * @returns The members of the event.
 */
export function refEventOf(reader: PayloadReader, paths: RefPaths): EventBody {
  const repository = repositoryOf(reader, paths)
  const ref = reader.member(['ref'], (value) => typeof value === 'string' && REF_PREFIXES.some((prefix) => value.startsWith(prefix)))
  const before = reader.member(['before'], (value) => typeof value === 'string' && OBJECT_ID.test(value)) as string
  const after = reader.member(
    ['after'],
    (value) => typeof value === 'string' && OBJECT_ID.test(value) && typeof before === 'string' && value.length === before.length
  )
  return { type: 'ref', repository, ref: ref as string, before, after: after as string }
}

/**
 * Tells whether a value is a run's id: a non-negative safe integer.
 *
 * @param value - Any value.
 * @returns `true` for such a number.
 */
function isRunId(value: unknown): boolean {
  return typeof value === 'number' && isSafeInteger(value) && value >= 0
}

/**
 * Reads the members of a run event, in the order of its table: the repository, the run's id, name, page, commit, ref name, trigger,
 * then its state.
 *
 * @param reader - The body's reader, after the agreement was checked.
 * @param paths - Where the host keeps each member, and how its state is read.
 * @returns The members of the event.
 */
export function runEventOf(reader: PayloadReader, paths: RunPaths): EventBody {
  const repository = repositoryOf(reader, paths)
  const id = reader.member(paths.id, isRunId)
  const name = textOrNull(reader.member(paths.name, isTextOrNone))
  const url = textOrNull(reader.member(paths.runUrl, isTextOrNone))
  const commit = textOrNull(reader.member(paths.commit, isTextOrNone))
  const refName = textOrNull(reader.member(paths.refName, isTextOrNone))
  const trigger = paths.triggerOf(textOrNull(reader.member(paths.trigger, isTextOrNone)))
  const run: WebhookRun = { id: `${id}`, name, url, commit, refName, trigger, ...paths.stateOf(reader) }
  return { type: 'run', repository, run }
}

/**
 * Tells how a run ended, by the rule of `HostJob.outcome`: `success`, `cancelled` and `skipped` keep their word, and every other
 * ending is a failure.
 *
 * @param word - The host's word for the ending.
 * @returns `success`, `cancelled`, `skipped` or `failure`.
 */
export function endedOutcomeOf(word: unknown): HostJob['outcome'] {
  return word === 'success' || word === 'cancelled' || word === 'skipped' ? word : 'failure'
}

/**
 * Reads a delivery a host's verifier judged: the type from the header, the key, then, for a ref or a run, the body.
 *
 * @param verified - What the host's verifier answered.
 * @param body - The body as it arrived.
 * @param host - What is the host's own.
 * @returns The reading.
 */
export async function readDelivery(verified: boolean, body: WebhookBody, host: DeliveryHost): Promise<WebhookReading> {
  if (!verified) return SIGNATURE_REFUSED
  // why: the verifier accepts only a body it could take as bytes
  const bytes = bodyBytesOf(body) as Uint8Array<ArrayBuffer>
  const base: WebhookEventBase = { kind: host.kind, name: textHeader(host.name), delivery: await host.key(bytes) }
  if (host.type === 'other') return accepted({ ...base, type: 'other' })
  const root = jsonObjectOf(bytes)
  if (root === null) return BODY_REFUSED
  const reader = payloadReader(root)
  return readingOf(reader, base, host.read(reader))
}

/**
 * Reads a header's value as the name of an event.
 *
 * @param value - The header, as `headerOf` answered it.
 * @returns The value, or null where the request has none or repeats it.
 */
export function textHeader(value: string | null | undefined): string | null {
  return typeof value === 'string' ? value : null
}

/**
 * Answers the reading of a body once every member was read.
 *
 * @param reader - The body's reader.
 * @param base - What every event says.
 * @param body - The members read.
 * @returns The event, or the refusal that names the first member that failed.
 */
export function readingOf(reader: PayloadReader, base: WebhookEventBase, body: EventBody): WebhookReading {
  const failed = reader.failed()
  return failed === null ? accepted({ ...base, ...body }) : eventRefused(failed)
}
