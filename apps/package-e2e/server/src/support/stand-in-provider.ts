/**
 * An OpenID Connect provider for the identity suite, on a loopback port the operating system picks.
 *
 * It is written on `node:http` and `node:crypto` alone, so it shares no code with the package it tests: it publishes a
 * discovery document and a key set, authorises a sign-in with the checks a provider makes of a code flow with PKCE,
 * exchanges a code once for an id token it signs itself, and mints workload tokens of its own issuer. A spec turns
 * who signs in, which algorithm signs, what the next answer gets wrong and which keys are current on the handle.
 *
 * @module stand-in-provider
 */

import type { KeyObject } from 'node:crypto'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import { createServer } from 'node:http'

/** The algorithms the stand-in signs with. */
export type StandInAlgorithm = 'RS256' | 'ES256'

/** What one answer of the token endpoint gets wrong. */
export type StandInFault = 'nonce' | 'audience' | 'issuer' | 'expired' | 'signature' | 'token-status'

/** The one client the stand-in knows. */
export interface StandInClient {
  /** The client's id. */
  readonly clientId: string
  /** The client's secret, as the client holds it. */
  readonly clientSecret: string
  /** The one address a sign-in may come back to, compared exactly. */
  readonly redirectUri: string
}

/** One request the stand-in was asked. */
export interface StandInRequest {
  /** The request method. */
  readonly method: string
  /** The path, without the query. */
  readonly path: string
  /** The query's parameters. */
  readonly query: Readonly<Record<string, string>>
  /** The `Authorization` header, when there was one. */
  readonly authorization: string | undefined
  /** The parameters of a form body. */
  readonly form: Readonly<Record<string, string>>
}

/** What a spec holds of a running stand-in. */
export interface StandInProvider {
  /** The issuer: `http://127.0.0.1:<port>`, without a trailing slash. */
  readonly issuer: string
  /** Sets who the next sign-in is, or nobody: the sign-in then comes back refused. */
  signInAs(subject: string | null, groups?: readonly string[]): void
  /** Sets the algorithm the next tokens are signed with. */
  signWith(algorithm: StandInAlgorithm): void
  /** Makes the next answer of the token endpoint wrong in one way. */
  fault(kind: StandInFault): void
  /** Replaces both keys, so that the key set holds new key ids only. */
  rotateKeys(): void
  /** Signs a workload token of this issuer, good for five minutes, with the claims given on top. */
  mint(claims: Readonly<Record<string, unknown>>): string
  /** Lists what the stand-in was asked so far, oldest first. */
  requests(): readonly StandInRequest[]
  /** Stops listening. */
  close(): Promise<void>
}

/** One signing key and what the key set publishes of it. */
interface SigningKey {
  /** The key id. */
  readonly kid: string
  /** The private half. */
  readonly privateKey: KeyObject
  /** The public half as a JWK, with its key id, use and algorithm. */
  readonly jwk: Readonly<Record<string, unknown>>
}

/** A code the stand-in issued and has not yet exchanged. */
interface IssuedCode {
  /** The challenge the sign-in was started with. */
  readonly challenge: string
  /** The nonce the id token must carry. */
  readonly nonce: string
  /** Who signed in. */
  readonly subject: string
  /** The groups of that person. */
  readonly groups: readonly string[]
}

/** What a spec turns between requests. */
interface Turned {
  /** Who the next sign-in is. */
  person: Pick<IssuedCode, 'subject' | 'groups'> | null
  /** The algorithm the next tokens are signed with. */
  algorithm: StandInAlgorithm
  /** What the next answer of the token endpoint gets wrong. */
  fault: StandInFault | null
  /** The current keys, by algorithm. */
  keys: Record<StandInAlgorithm, SigningKey>
  /** How many times the keys were made. */
  generation: number
}

// note: Five minutes, in seconds: how long a token of the stand-in is good for.
const LIFETIME = 300

// note: The most bytes of a request body the stand-in reads.
const LONGEST_BODY = 65536

/**
 * Makes the two keys of one generation.
 *
 * @param generation - The count the key ids end with.
 * @returns One RSA key and one P-256 key.
 */
function makeKeys(generation: number): Record<StandInAlgorithm, SigningKey> {
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const published = (key: KeyObject, kid: string, alg: StandInAlgorithm): SigningKey['jwk'] => ({
    ...key.export({ format: 'jwk' }),
    kid,
    use: 'sig',
    alg,
  })
  return {
    RS256: { kid: `rsa-${generation}`, privateKey: rsa.privateKey, jwk: published(rsa.publicKey, `rsa-${generation}`, 'RS256') },
    ES256: { kid: `ec-${generation}`, privateKey: ec.privateKey, jwk: published(ec.publicKey, `ec-${generation}`, 'ES256') },
  }
}

/**
 * Signs claims as a compact JWS.
 *
 * @param key - The key to sign with.
 * @param algorithm - The algorithm the header names.
 * @param claims - The payload.
 * @param spoiled - Whether one bit of the signature is flipped after signing.
 * @returns The three segments, joined.
 */
function signed(key: SigningKey, algorithm: StandInAlgorithm, claims: Readonly<Record<string, unknown>>, spoiled = false): string {
  const segment = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url')
  const input = `${segment({ alg: algorithm, kid: key.kid, typ: 'JWT' })}.${segment(claims)}`
  const signature = sign('sha256', Buffer.from(input), { key: key.privateKey, dsaEncoding: 'ieee-p1363' })
  if (spoiled) signature[0] ^= 1
  return `${input}.${signature.toString('base64url')}`
}

/**
 * Decodes one half of a Basic credential a client form-encoded.
 *
 * @param part - The half as it stood in the header.
 * @returns The text, or `null` when it is no form encoding.
 */
function formDecoded(part: string): string | null {
  try {
    return decodeURIComponent(part.replace(/\+/g, ' '))
  } catch {
    return null
  }
}

/**
 * Tells whether a request carries the client's Basic credential.
 *
 * @param header - The `Authorization` header.
 * @param client - The client the stand-in knows.
 * @returns `true` when both halves decode to the client's id and secret.
 */
function isClient(header: string | undefined, client: StandInClient): boolean {
  if (header === undefined || !header.startsWith('Basic ')) return false
  const pair = Buffer.from(header.slice('Basic '.length), 'base64').toString('utf8')
  const at = pair.indexOf(':')
  return at !== -1 && formDecoded(pair.slice(0, at)) === client.clientId && formDecoded(pair.slice(at + 1)) === client.clientSecret
}

/**
 * Writes a JSON answer.
 *
 * @param response - The response to end.
 * @param status - The status code to answer with.
 * @param body - The value to send.
 */
function answer(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  response.end(JSON.stringify(body))
}

/**
 * Builds the claims of an id token, with one of them wrong when a fault asks for it.
 *
 * @param issuer - The stand-in's issuer.
 * @param client - The client the token is for.
 * @param code - What the exchanged code stood for.
 * @param fault - What this answer gets wrong.
 * @returns The payload.
 */
function idTokenClaims(issuer: string, client: StandInClient, code: IssuedCode, fault: StandInFault | null): Record<string, unknown> {
  const now = Math.floor(Date.now() / 1000)
  // why: an expired token is one whose whole life is further in the past than any tolerance a relying party allows itself
  const issuedAt = fault === 'expired' ? now - 7200 : now
  return {
    iss: fault === 'issuer' ? `${issuer}/another` : issuer,
    sub: code.subject,
    aud: fault === 'audience' ? `${client.clientId}-another` : client.clientId,
    iat: issuedAt,
    exp: issuedAt + LIFETIME,
    nonce: fault === 'nonce' ? randomBytes(16).toString('base64url') : code.nonce,
    groups: code.groups,
  }
}

/**
 * Starts the stand-in on a loopback port the operating system picks.
 *
 * @param client - The one client it knows.
 * @returns The handle a spec turns it with, once it listens.
 */
export function startStandInProvider(client: StandInClient): Promise<StandInProvider> {
  const turned: Turned = { person: null, algorithm: 'ES256', fault: null, keys: makeKeys(1), generation: 1 }
  const codes = new Map<string, IssuedCode>()
  const asked: StandInRequest[] = []
  let issuer = ''

  const discovery = (): Record<string, unknown> => ({
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    jwks_uri: `${issuer}/jwks`,
    response_types_supported: ['code'],
    subject_types_supported: ['public'],
    id_token_signing_alg_values_supported: ['RS256', 'ES256'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic'],
    authorization_response_iss_parameter_supported: true,
  })

  const authorize = (query: URLSearchParams, response: ServerResponse): void => {
    const state = query.get('state')
    const nonce = query.get('nonce')
    const challenge = query.get('code_challenge')
    const sound =
      query.get('client_id') === client.clientId &&
      query.get('redirect_uri') === client.redirectUri &&
      query.get('response_type') === 'code' &&
      (query.get('scope') ?? '').split(' ').includes('openid') &&
      query.get('code_challenge_method') === 'S256'
    if (!sound || !state || !nonce || !challenge) return answer(response, 400, { error: 'invalid_request' })
    const back = new URLSearchParams(turned.person === null ? { error: 'access_denied' } : { code: randomBytes(24).toString('base64url') })
    if (turned.person !== null) codes.set(back.get('code') ?? '', { challenge, nonce, ...turned.person })
    back.set('state', state)
    back.set('iss', issuer)
    response.writeHead(302, { Location: `${client.redirectUri}?${back.toString()}`, 'Cache-Control': 'no-store' })
    response.end()
  }

  const token = (request: StandInRequest, response: ServerResponse): void => {
    if (!isClient(request.authorization, client)) return answer(response, 401, { error: 'invalid_client' })
    const code = codes.get(request.form.code ?? '')
    // why: a code is good once, whatever becomes of the exchange it was presented in
    codes.delete(request.form.code ?? '')
    const sound =
      code !== undefined &&
      request.form.grant_type === 'authorization_code' &&
      request.form.redirect_uri === client.redirectUri &&
      createHash('sha256')
        .update(request.form.code_verifier ?? '')
        .digest('base64url') === code.challenge
    if (code === undefined || !sound) return answer(response, 400, { error: 'invalid_grant' })
    const fault = turned.fault
    turned.fault = null
    if (fault === 'token-status') return answer(response, 500, { error: 'server_error' })
    const idToken = signed(
      turned.keys[turned.algorithm],
      turned.algorithm,
      idTokenClaims(issuer, client, code, fault),
      fault === 'signature'
    )
    return answer(response, 200, {
      access_token: randomBytes(24).toString('base64url'),
      token_type: 'Bearer',
      expires_in: LIFETIME,
      id_token: idToken,
    })
  }

  const route = (request: StandInRequest, response: ServerResponse): void => {
    if (request.method === 'GET' && request.path === '/.well-known/openid-configuration') return answer(response, 200, discovery())
    if (request.method === 'GET' && request.path === '/jwks')
      return answer(response, 200, { keys: [turned.keys.RS256.jwk, turned.keys.ES256.jwk] })
    if (request.method === 'GET' && request.path === '/authorize') return authorize(new URLSearchParams(request.query), response)
    if (request.method === 'POST' && request.path === '/token') return token(request, response)
    return answer(response, 404, { error: 'not_found' })
  }

  const listener = (incoming: IncomingMessage, response: ServerResponse): void => {
    const url = new URL(incoming.url ?? '/', issuer)
    const chunks: Buffer[] = []
    let length = 0
    incoming.on('data', (chunk: Buffer) => {
      length += chunk.length
      if (length <= LONGEST_BODY) chunks.push(chunk)
    })
    incoming.on('end', () => {
      const request: StandInRequest = {
        method: incoming.method ?? '',
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        authorization: incoming.headers.authorization,
        form: Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8'))),
      }
      asked.push(request)
      route(request, response)
    })
  }

  const handle = (server: Server): StandInProvider => ({
    issuer,
    signInAs: (subject, groups = []) => {
      turned.person = subject === null ? null : { subject, groups: [...groups] }
    },
    signWith: (algorithm) => {
      turned.algorithm = algorithm
    },
    fault: (kind) => {
      turned.fault = kind
    },
    rotateKeys: () => {
      turned.generation += 1
      turned.keys = makeKeys(turned.generation)
    },
    mint: (claims) => {
      const now = Math.floor(Date.now() / 1000)
      return signed(turned.keys[turned.algorithm], turned.algorithm, { iss: issuer, iat: now, exp: now + LIFETIME, ...claims })
    },
    requests: () => [...asked],
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  })

  return new Promise((resolve, reject) => {
    const server = createServer(listener)
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      resolve(handle(server))
    })
  })
}
