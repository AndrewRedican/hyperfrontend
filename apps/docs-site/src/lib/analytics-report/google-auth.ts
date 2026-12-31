/**
 * Read-only access to the Google Analytics Data API for the operator's
 * report: a service account's key signs a short-lived assertion, which Google
 * exchanges for an access token limited to the `analytics.readonly` scope.
 * Nothing here prints, logs or returns the key, the assertion or the token
 * outside the request that needs it.
 */
import type { ReportProblem } from './options'
import { createSign } from 'node:crypto'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** The only scope the report asks for. */
export const ANALYTICS_READONLY_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'

/** The only token endpoint an assertion is ever sent to, whatever a key file names. */
export const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token'

/** The fields of a service-account key file the report uses. */
export interface ServiceAccountKey {
  /** The service account's address. */
  clientEmail: string
  /** Its PEM-encoded private key. */
  privateKey: string
}

/** The request a {@link Fetch} sends: always a POST with a text body. */
export interface FetchInit {
  /** The HTTP method. */
  method: string
  /** The request headers. */
  headers: Record<string, string>
  /** The request body, already encoded. */
  body: string
}

/** The slice of a `fetch` response the report reads. */
export interface FetchResponse {
  /** Whether the status is 2xx. */
  ok: boolean
  /** The HTTP status. */
  status: number
  /** Reads the body as text. */
  text(): Promise<string>
}

/** The `fetch` slice the report needs, injectable for tests. */
export type Fetch = (url: string, init: FetchInit) => Promise<FetchResponse>

/** A key file that reads as a service account's key. */
export interface ReadServiceAccountKey {
  /** Discriminator. */
  ok: true
  /** The key. */
  key: ServiceAccountKey
}

/** An access token Google granted. */
export interface GrantedToken {
  /** Discriminator. */
  ok: true
  /** The bearer token, valid for an hour, for the `analytics.readonly` scope only. */
  token: string
}

/**
 * Reads a service-account key file's contents.
 *
 * @param text - The file's contents.
 * @returns The key, or a problem that names no secret.
 */
export function readServiceAccountKey(text: string): ReadServiceAccountKey | ReportProblem {
  let value: unknown
  try {
    value = parse(text)
  } catch {
    return { ok: false, problem: 'the credentials file is not JSON' }
  }
  const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  if (record['type'] !== 'service_account' || typeof record['client_email'] !== 'string' || typeof record['private_key'] !== 'string') {
    return { ok: false, problem: 'the credentials file is not a service-account key' }
  }
  if (typeof record['token_uri'] === 'string' && record['token_uri'] !== GOOGLE_TOKEN_URI) {
    return { ok: false, problem: `the credentials file names a token endpoint other than ${GOOGLE_TOKEN_URI}` }
  }
  return { ok: true, key: { clientEmail: record['client_email'], privateKey: record['private_key'] } }
}

/**
 * Encodes bytes or text as base64url without padding.
 *
 * @param value - Text, or the signature's bytes.
 * @returns The base64url encoding, unpadded, as JWT segments are written.
 */
function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url')
}

/**
 * Signs the assertion a service account trades for an access token.
 *
 * @param key - The address and private key read from the key file.
 * @param nowSeconds - The current time, in seconds since the epoch.
 * @returns The signed JWT, valid for ten minutes.
 */
export function signAssertion(key: ServiceAccountKey, nowSeconds: number): string {
  const header = base64url(stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = base64url(
    stringify({ iss: key.clientEmail, scope: ANALYTICS_READONLY_SCOPE, aud: GOOGLE_TOKEN_URI, iat: nowSeconds, exp: nowSeconds + 600 })
  )
  const signer = createSign('RSA-SHA256')
  signer.update(`${header}.${claims}`)
  return `${header}.${claims}.${base64url(signer.sign(key.privateKey))}`
}

/**
 * Trades a service account's assertion for an access token.
 *
 * @param key - The address and private key read from the key file.
 * @param fetch - Sends the request to Google; injected so tests need no network.
 * @param nowSeconds - The current time, in seconds since the epoch.
 * @returns The access token, or a problem that names no secret.
 */
export async function serviceAccountToken(key: ServiceAccountKey, fetch: Fetch, nowSeconds: number): Promise<GrantedToken | ReportProblem> {
  let assertion: string
  try {
    assertion = signAssertion(key, nowSeconds)
  } catch {
    return { ok: false, problem: 'the private key in the credentials file could not sign' }
  }
  const body = createURLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }).toString()
  const response = await fetch(GOOGLE_TOKEN_URI, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body })
  let answer: Record<string, unknown> = {}
  try {
    const parsed: unknown = parse(await response.text())
    answer = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>
  } catch {
    // why: a body that is not JSON still ends in the status check below
  }
  if (!response.ok || typeof answer['access_token'] !== 'string') {
    const reason = typeof answer['error'] === 'string' ? answer['error'] : 'no token'
    return { ok: false, problem: `Google refused the service account (${response.status}, ${reason})` }
  }
  return { ok: true, token: answer['access_token'] }
}
