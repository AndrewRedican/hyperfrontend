/* lint-disable workspace/lib-require-jsdoc-example */
import { createHash, createHmac } from 'node:crypto'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** A request to an S3-compatible store, before it is signed. */
export interface S3Request {
  /** The HTTP method. */
  readonly method: string
  /** The host the request is sent to, with its port when the URL names one. */
  readonly host: string
  /** The path, encoded, from its leading slash. */
  readonly path: string
  /** The query, by name; a subresource without a value has the empty text. */
  readonly query: Readonly<Record<string, string>>
  /** The headers to sign beside the host, the date and the payload's digest, by lower-case name. */
  readonly headers: Readonly<Record<string, string>>
  /** The SHA-256 of the body, in lower-case hexadecimal. */
  readonly payload: string
}

/** Whose signature a request carries. */
export interface S3Credentials {
  /** The region the signature is scoped to. */
  readonly region: string
  /** The access key's id. */
  readonly accessKeyId: string
  /** The secret access key. */
  readonly secretAccessKey: string
}

/** The SHA-256 of no bytes: the payload of a request without a body. */
export const EMPTY_SHA256 = /*#__PURE__*/ createHash('sha256').update('').digest('hex')

/**
 * Encodes a text as AWS Signature Version 4 canonicalises it: every byte but the unreserved characters of RFC 3986 as a percent and two
 * upper-case hexadecimal digits.
 *
 * @param text - A path segment, or a query name or value.
 * @returns The encoded text.
 */
export function uriEncode(text: string): string {
  return encodeURIComponent(text).replace(/[!'()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
}

/**
 * Writes an object's key, or a bucket and a key, as a URL's path: each segment encoded, the slashes kept.
 *
 * @param key - Segments joined by slashes.
 * @returns The path, without a leading slash.
 */
export function encodeKey(key: string): string {
  return key.split('/').map(uriEncode).join('/')
}

/**
 * Writes a query as a request sends it and as its signature reads it: each name and value encoded, the pairs in the order of their
 * encoded names.
 *
 * @param query - The query, by name.
 * @returns The query's text, without a question mark; empty for no pair.
 */
export function queryText(query: Readonly<Record<string, string>>): string {
  return keys(query)
    .map((name) => `${uriEncode(name)}=${uriEncode(query[name] as string)}`)
    .sort()
    .join('&')
}

/**
 * Keys a message with HMAC-SHA-256.
 *
 * @param key - What the code is made with.
 * @param message - What is keyed.
 * @returns The code.
 */
function hmac(key: Buffer | string, message: string): Buffer {
  return createHmac('sha256', key).update(message).digest()
}

/**
 * Signs a request with AWS Signature Version 4 for the service `s3`: the method, the path, the query, the host, the date, the payload's
 * digest and every header given, so a store refuses a request any of which was changed on the way.
 *
 * @param request - The method, the host, the path, the query, the headers to sign and the payload's digest.
 * @param credentials - The region and the key the signature is made with.
 * @param now - Wall time, in milliseconds, which the signature is dated by.
 * @returns The headers to send: those given, the date, the payload's digest and `authorization`. The host is the URL's own.
 */
export function signS3(request: S3Request, credentials: S3Credentials, now: number): Readonly<Record<string, string>> {
  const stamp = createDate(now)
    .toISOString()
    .replace(/[-:]|\.[0-9]{3}/g, '')
  const day = stamp.slice(0, 8)
  const sent: Readonly<Record<string, string>> = { ...request.headers, 'x-amz-content-sha256': request.payload, 'x-amz-date': stamp }
  const signed: Readonly<Record<string, string>> = { ...sent, host: request.host }
  const names = keys(signed).sort()
  const canonical = [
    request.method,
    request.path,
    queryText(request.query),
    ...names.map((name) => `${name}:${signed[name] as string}`),
    '',
    names.join(';'),
    request.payload,
  ].join('\n')
  const scope = `${day}/${credentials.region}/s3/aws4_request`
  const key = hmac(hmac(hmac(hmac(`AWS4${credentials.secretAccessKey}`, day), credentials.region), 's3'), 'aws4_request')
  const signature = hmac(key, ['AWS4-HMAC-SHA256', stamp, scope, createHash('sha256').update(canonical).digest('hex')].join('\n'))
  return freeze({
    ...sent,
    authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature.toString('hex')}`,
  })
}
