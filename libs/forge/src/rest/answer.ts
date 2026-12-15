/* lint-disable workspace/lib-require-jsdoc-example */
import type { ForgeError } from '../error'
import type { HostResponseHeaders } from '../host-environment'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createTextDecoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isNaN } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { forgeError } from '../error'
import { isHostRecord, unexpectedAnswer } from './record'

/** An answer with its body read. */
export interface RestAnswer {
  /** The HTTP status. */
  readonly status: number
  /** The answer's headers. */
  readonly headers: HostResponseHeaders
  /** The body, whole. */
  readonly text: string
}

/** What a failure's message is written with. */
export interface FailedCall {
  /** The host's name, for a person. */
  readonly host: string
  /** The method and the path that was called, without its query. */
  readonly call: string
  /** The token, which no message may hold. */
  readonly token: string
  /** What the host's explanation of a wait reads like where nothing else tells it from a refusal, or null. */
  readonly limitPhrase: RegExp | null
}

// note: The largest body that is read: a page of a hundred records whose texts are at a host's own limit fits in it.
const MAX_BODY_BYTES = 32 * 1024 * 1024

/** The detail of the failure a body past that bound is. */
export const TOO_LARGE = 'answer-too-large'

// note: The longest sentence of a host a message quotes.
const MAX_QUOTE = 300

// note: How deep a host's explanation is looked for in its body.
const MAX_DEPTH = 4

// note: A count or a time a host writes in a header: whole seconds. A date is not read as one.
const DIGITS = /^[0-9]{1,12}$/

// note: What may not reach a terminal or split a log's line: control and formatting characters, and the two separators of lines.
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu

// note: The members a host explains a failure in.
const EXPLANATIONS: readonly string[] = ['message', 'error', 'errors']

/**
 * Reads a body to its end, and gives up on one that is larger than any answer asked for.
 *
 * @param body - The body as it arrives, or null where there is none.
 * @returns The text, or null for a body past the bound.
 */
export async function readBody(body: ReadableStream<Uint8Array> | null): Promise<string | null> {
  if (body === null) {
    return ''
  }
  const reader = body.getReader()
  const decoder = createTextDecoder()
  let size = 0
  let text = ''
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength
    if (size > MAX_BODY_BYTES) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(part.value, { stream: true })
  }
  return text + decoder.decode()
}

/**
 * Reads the JSON of an answer.
 *
 * @param answer - An answer the host accepted the call with.
 * @returns The parsed body.
 */
export function jsonOf(answer: RestAnswer): unknown {
  try {
    return parse(answer.text)
  } catch {
    // why: a page of a proxy or a sign-in answered in the host's place; its text is not quoted, since nobody knows what it holds
    throw unexpectedAnswer('JSON')
  }
}

/**
 * Collects what a host says about a failure: a text, a list of them, or an object that holds either under the name of a field.
 *
 * @param value - The body, or a part of it.
 * @param depth - How much deeper to look.
 * @returns Every sentence found.
 */
function sentencesOf(value: unknown, depth: number): readonly string[] {
  if (typeof value === 'string') {
    return [value]
  }
  if (depth === 0) {
    return []
  }
  if (isArray(value)) {
    return value.flatMap((entry) => sentencesOf(entry, depth - 1))
  }
  if (!isHostRecord(value)) {
    return []
  }
  const explained = EXPLANATIONS.filter((key) => value[key] !== undefined)
  return explained.length > 0
    ? explained.flatMap((key) => sentencesOf(value[key], depth - 1))
    : entries(value).flatMap(([key, held]) => sentencesOf(held, depth - 1).map((sentence) => `${key} ${sentence}`))
}

/**
 * Quotes a host's explanation of a failure, safe to print: one line, bounded, without the token.
 *
 * @param text - The body of the failure.
 * @param token - The token, cut out wherever a host echoes it.
 * @returns The quotation with what leads up to it, or the empty text where the host explained nothing.
 */
function quotationOf(text: string, token: string): string {
  let body: unknown
  try {
    body = parse(text)
  } catch {
    return ''
  }
  // why: a bare text or a list at the top is no explanation of a host's
  const said = isHostRecord(body) ? sentencesOf(body, MAX_DEPTH) : []
  const line = said.join('; ').replace(UNPRINTABLE, ' ').split(token).join('[token]').trim()
  return line === '' ? '' : `: ${line.slice(0, MAX_QUOTE)}`
}

/**
 * Reads a header that holds a whole number.
 *
 * @param headers - The answer's headers.
 * @param names - The header's name on each host that has one.
 * @returns The number of the first header that holds one, or null.
 */
function numberIn(headers: HostResponseHeaders, ...names: readonly string[]): number | null {
  const found = names.map((name) => headers.get(name)).find((value) => value !== null && DIGITS.test(value))
  return found === undefined ? null : +(found as string)
}

/**
 * Works out how long a host asked to wait from when its limit starts afresh, by the host's own clock, so a wrong clock here changes nothing.
 * Where calls are left, the limit that was met is another one, and its end is not said.
 *
 * @param headers - The answer's headers.
 * @returns The wait in milliseconds, or undefined where the answer does not say.
 */
function untilReset(headers: HostResponseHeaders): number | undefined {
  const left = numberIn(headers, 'x-ratelimit-remaining', 'ratelimit-remaining') ?? 0
  const reset = numberIn(headers, 'x-ratelimit-reset', 'ratelimit-reset')
  const answeredAt = dateParse(headers.get('date') ?? '')
  return left > 0 || reset === null || isNaN(answeredAt) ? undefined : max(0, reset * 1000 - answeredAt)
}

/**
 * Builds the error for an answer whose status is a failure. A wait the host asks for is `limited` whatever the status,
 * a failure on its side is `unavailable`, and everything else is `refused`.
 *
 * @param answer - What the host answered with the status of a failure.
 * @param failed - The call, the host and the token.
 * @returns The error to reject with.
 */
export function failureOf(answer: RestAnswer, failed: FailedCall): ForgeError {
  const { status, headers, text } = answer
  const retryAfter = numberIn(headers, 'retry-after')
  const spent = numberIn(headers, 'x-ratelimit-remaining', 'ratelimit-remaining') === 0 || (failed.limitPhrase?.test(text) ?? false)
  const message = `${failed.host} answered ${status} to ${failed.call}${quotationOf(text, failed.token)}`
  if (status === 429 || retryAfter !== null || (status === 403 && spent)) {
    const retryAfterMs = retryAfter === null ? untilReset(headers) : retryAfter * 1000
    return forgeError('limited', message, { detail: `${status}`, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) })
  }
  return forgeError(status >= 500 ? 'unavailable' : 'refused', message, { detail: `${status}` })
}
