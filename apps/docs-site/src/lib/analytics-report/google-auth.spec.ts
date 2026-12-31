import type { Fetch } from './google-auth'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ANALYTICS_READONLY_SCOPE, GOOGLE_TOKEN_URI, readServiceAccountKey, serviceAccountToken, signAssertion } from './google-auth'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const KEY = {
  clientEmail: 'report@example.iam.gserviceaccount.com',
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
}

/**
 * A transport that answers every request the same way and records them.
 *
 * @param status - The status answered.
 * @param text - The body answered.
 * @returns The transport and its record.
 */
function answering(status: number, text: string): Fetch & { calls: Array<{ url: string; body: string }> } {
  const calls: Array<{ url: string; body: string }> = []
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, body: init.body })
    return { ok: status < 400, status, text: async () => text }
  }
  return Object.assign(fetch, { calls })
}

describe('readServiceAccountKey', () => {
  const file = { type: 'service_account', client_email: KEY.clientEmail, private_key: KEY.privateKey, token_uri: GOOGLE_TOKEN_URI }

  it('reads a service-account key', () => {
    expect(readServiceAccountKey(JSON.stringify(file))).toEqual({ ok: true, key: KEY })
  })

  it.each([
    ['{', 'the credentials file is not JSON'],
    ['null', 'the credentials file is not a service-account key'],
    [JSON.stringify({ ...file, type: 'authorized_user' }), 'the credentials file is not a service-account key'],
    [
      JSON.stringify({ ...file, token_uri: 'https://attacker.example/token' }),
      `the credentials file names a token endpoint other than ${GOOGLE_TOKEN_URI}`,
    ],
  ])('refuses %s without repeating its contents', (text, problem) => {
    expect(readServiceAccountKey(text)).toEqual({ ok: false, problem })
  })
})

describe('signAssertion', () => {
  it('signs a ten-minute, read-only assertion for the google token endpoint', () => {
    const [header, claims, signature] = signAssertion(KEY, 1_000).split('.')
    const verifier = createVerify('RSA-SHA256')
    verifier.update(`${header}.${claims}`)
    expect([
      JSON.parse(Buffer.from(claims, 'base64url').toString()),
      verifier.verify(publicKey, Buffer.from(signature, 'base64url')),
    ]).toEqual([{ iss: KEY.clientEmail, scope: ANALYTICS_READONLY_SCOPE, aud: GOOGLE_TOKEN_URI, iat: 1_000, exp: 1_600 }, true])
  })
})

describe('serviceAccountToken', () => {
  it('trades the assertion at the google token endpoint', async () => {
    const fetch = answering(200, '{"access_token":"ya29.test","expires_in":3599}')
    const token = await serviceAccountToken(KEY, fetch, 1_000)
    expect([token, fetch.calls[0].url, new URLSearchParams(fetch.calls[0].body).get('grant_type')]).toEqual([
      { ok: true, token: 'ya29.test' },
      GOOGLE_TOKEN_URI,
      'urn:ietf:params:oauth:grant-type:jwt-bearer',
    ])
  })

  it('names the refusal without the assertion', async () => {
    expect(await serviceAccountToken(KEY, answering(400, '{"error":"invalid_grant"}'), 1_000)).toEqual({
      ok: false,
      problem: 'Google refused the service account (400, invalid_grant)',
    })
  })

  it('survives a body that is not json', async () => {
    expect(await serviceAccountToken(KEY, answering(502, '<html>'), 1_000)).toEqual({
      ok: false,
      problem: 'Google refused the service account (502, no token)',
    })
  })

  it('reports a key that cannot sign before sending anything', async () => {
    const fetch = answering(200, '{}')
    expect([await serviceAccountToken({ ...KEY, privateKey: 'not a key' }, fetch, 1_000), fetch.calls]).toEqual([
      { ok: false, problem: 'the private key in the credentials file could not sign' },
      [],
    ])
  })
})
