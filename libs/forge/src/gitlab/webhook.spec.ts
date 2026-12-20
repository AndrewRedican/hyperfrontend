import type { IncomingHttpHeaders, Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { afterEach } from 'node:test'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { describe, expect, it } from '@hyperfrontend/testing'
import { recordingCrypto, useCryptoReplacement } from '../signature/__test-utils__/crypto'
import { verifyGitlabWebhook } from './webhook'

// note: Standard Webhooks' published test delivery, which is GitLab's scheme under a signing token.
const SIGNING_TOKEN = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw'
const ID = 'msg_p5jXN8AQM9LWM0D4loKWxJek'
const TIMESTAMP = 1614265330
const BODY = '{"test": 2432232314}'
const SIGNATURE = 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE='
const NOW = TIMESTAMP * 1000
const SIGNED = { 'webhook-id': ID, 'webhook-timestamp': `${TIMESTAMP}`, 'webhook-signature': SIGNATURE }

const SECRET_TOKEN = 'a-gitlab-secret-token'

/**
 * A `v1` item of `webhook-signature` for a delivery under a signing token, computed by node:crypto.
 *
 * @param token - The signing token, `whsec_` and its key in base64.
 * @param id - The delivery's `webhook-id`.
 * @param timestamp - Its `webhook-timestamp`.
 * @param body - Its body.
 * @returns `v1,` and the signature in base64.
 */
function itemOf(token: string, id: string, timestamp: string, body: string): string {
  const key = Buffer.from(token.slice('whsec_'.length), 'base64')
  return `v1,${createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64')}`
}

/**
 * The headers of the published delivery with some replaced.
 *
 * @param changes - The headers to replace or add.
 * @returns The headers.
 */
function signedWith(changes: Readonly<Record<string, string | undefined>>): Record<string, string | undefined> {
  return { ...SIGNED, ...changes }
}

describe('verifyGitlabWebhook', () => {
  describe('under a signing token', () => {
    const fresh = `whsec_${randomBytes(32).toString('base64')}`
    const uuid = randomUUID()

    it.each([
      ['the published delivery', SIGNED, BODY, SIGNING_TOKEN],
      [
        'a delivery shaped as GitLab sends it, with a fresh key and a UUID',
        { 'webhook-id': uuid, 'webhook-timestamp': `${TIMESTAMP}`, 'webhook-signature': itemOf(fresh, uuid, `${TIMESTAMP}`, BODY) },
        BODY,
        fresh,
      ],
      [
        'an item of another version before the v1 item',
        signedWith({ 'webhook-signature': `v2a,c2lnbmVk ${SIGNATURE}` }),
        BODY,
        SIGNING_TOKEN,
      ],
      [
        'two v1 items, the second valid, as a rotation sends',
        signedWith({ 'webhook-signature': `${itemOf(fresh, ID, `${TIMESTAMP}`, BODY)} ${SIGNATURE}` }),
        BODY,
        SIGNING_TOKEN,
      ],
    ])('accepts %s', async (_name, headers, body, token) => {
      expect(await verifyGitlabWebhook(headers, body, token, { now: NOW })).toBe(true)
    })

    it('accepts the body as bytes', async () => {
      expect(await verifyGitlabWebhook(SIGNED, new TextEncoder().encode(BODY), SIGNING_TOKEN, { now: NOW })).toBe(true)
    })

    it('accepts a Headers', async () => {
      expect(await verifyGitlabWebhook(new Headers(SIGNED), BODY, SIGNING_TOKEN, { now: NOW })).toBe(true)
    })

    it.each([
      ['300 s after the timestamp', NOW + 300_000, undefined],
      ['300 s before the timestamp', NOW - 300_000, undefined],
      ['the exact second under a tolerance of 0', NOW + 999, 0],
    ])('accepts a clock %s', async (_name, now, toleranceSeconds) => {
      expect(await verifyGitlabWebhook(SIGNED, BODY, SIGNING_TOKEN, { now, toleranceSeconds })).toBe(true)
    })

    it.each([
      ['no options', undefined],
      ['options without a clock', { toleranceSeconds: 300 }],
    ])('reads the clock when the call is made, given %s', async (_name, options) => {
      const timestamp = `${floor(dateNow() / 1000)}`
      const headers = { 'webhook-id': ID, 'webhook-timestamp': timestamp, 'webhook-signature': itemOf(SIGNING_TOKEN, ID, timestamp, BODY) }
      expect(await verifyGitlabWebhook(headers, BODY, SIGNING_TOKEN, options)).toBe(true)
    })

    it.each([
      ['301 s old', NOW + 301_000],
      ['301 s ahead', NOW - 301_000],
      ['an hour old', NOW + 3_600_000],
    ])('refuses a delivery %s', async (_name, now) => {
      expect(await verifyGitlabWebhook(SIGNED, BODY, SIGNING_TOKEN, { now })).toBe(false)
    })

    it.each([
      ['another body', SIGNED, `${BODY} `],
      ['another id', signedWith({ 'webhook-id': 'msg_another' }), BODY],
      ['another timestamp', signedWith({ 'webhook-timestamp': `${TIMESTAMP + 1}` }), BODY],
      ['the signature of another key', signedWith({ 'webhook-signature': itemOf(fresh, ID, `${TIMESTAMP}`, BODY) }), BODY],
      [
        'no webhook-signature beside X-Gitlab-Token equal to the token: no downgrade',
        signedWith({ 'webhook-signature': undefined, 'x-gitlab-token': SIGNING_TOKEN }),
        BODY,
      ],
      ['no webhook-id', signedWith({ 'webhook-id': undefined }), BODY],
      ['no webhook-timestamp', signedWith({ 'webhook-timestamp': undefined }), BODY],
      ['an id with a dot', signedWith({ 'webhook-id': 'msg.p5jXN8AQM9LWM0D4loKWxJek' }), BODY],
      ['an id of 256 characters', signedWith({ 'webhook-id': 'm'.repeat(256) }), BODY],
      ['a timestamp with a leading 0', signedWith({ 'webhook-timestamp': `0${TIMESTAMP}` }), BODY],
      ['a timestamp with a sign', signedWith({ 'webhook-timestamp': `+${TIMESTAMP}` }), BODY],
      ['a timestamp with a fraction', signedWith({ 'webhook-timestamp': `${TIMESTAMP}.0` }), BODY],
      ['a timestamp of 12 digits', signedWith({ 'webhook-timestamp': '161426533000' }), BODY],
      ['an empty item between two spaces', signedWith({ 'webhook-signature': `${SIGNATURE}  ${SIGNATURE}` }), BODY],
      ['a v1 item of 43 characters', signedWith({ 'webhook-signature': SIGNATURE.slice(0, -1) }), BODY],
      ['a v1 item without its padding', signedWith({ 'webhook-signature': `${SIGNATURE.slice(0, -1)}A` }), BODY],
      ['only an item of another version', signedWith({ 'webhook-signature': 'v2a,c2lnbmVk' }), BODY],
      ['two webhook-signature keys', { ...SIGNED, 'Webhook-Signature': SIGNATURE }, BODY],
    ])('refuses %s', async (_name, headers, body) => {
      expect(await verifyGitlabWebhook(headers, body, SIGNING_TOKEN, { now: NOW })).toBe(false)
    })

    it.each([
      ['whsec_ alone', 'whsec_'],
      ['base64 missing its padding', 'whsec_AP9+/w'],
      ['base64 with a space', 'whsec_MfKQ9r8GKYqrTwjU PD8ILPZIo2LaLaSw'],
      ['a character outside the alphabet', 'whsec_MfKQ9r8GKYqrTwjU-D8ILPZIo2LaLaSw'],
    ])('refuses a signing token that is %s', async (_name, token) => {
      expect(await verifyGitlabWebhook(SIGNED, BODY, token, { now: NOW })).toBe(false)
    })

    it.each([
      ['a tolerance of -1', { now: NOW, toleranceSeconds: -1 }],
      ['a tolerance of 1.5', { now: NOW, toleranceSeconds: 1.5 }],
      ['a tolerance written as a text', { now: NOW, toleranceSeconds: '300' }],
      ['a clock of NaN', { now: NaN }],
      ['options that are a number', 5],
    ])('refuses %s', async (_name, options) => {
      expect(await verifyGitlabWebhook(SIGNED, BODY, SIGNING_TOKEN, options as never)).toBe(false)
    })
  })

  describe('under a secret token', () => {
    it.each([
      ['the token equal to the secret', { 'X-Gitlab-Token': SECRET_TOKEN }, BODY, SECRET_TOKEN],
      ['any body with the right token', { 'x-gitlab-token': SECRET_TOKEN }, 'another body', SECRET_TOKEN],
      ['a secret that is not ASCII, whose token arrives as its byte string', { 'x-gitlab-token': 'clÃ©-secrÃ¨te' }, BODY, 'clé-secrète'],
    ])('accepts %s', async (_name, headers, body, secret) => {
      expect(await verifyGitlabWebhook(headers, body, secret)).toBe(true)
    })

    it('ignores options and a valid webhook-signature', async () => {
      expect(await verifyGitlabWebhook({ ...SIGNED, 'x-gitlab-token': SECRET_TOKEN }, BODY, SECRET_TOKEN, 5 as never)).toBe(true)
    })

    it.each([
      ['a different token', { 'x-gitlab-token': 'another-secret-token' }, SECRET_TOKEN],
      ['a prefix of the secret', { 'x-gitlab-token': SECRET_TOKEN.slice(0, -1) }, SECRET_TOKEN],
      ['the secret and one character more', { 'x-gitlab-token': `${SECRET_TOKEN}x` }, SECRET_TOKEN],
      ['no header beside a valid webhook-signature: no upgrade either', SIGNED, SECRET_TOKEN],
      ['an empty header', { 'x-gitlab-token': '' }, SECRET_TOKEN],
      ['two headers', { 'x-gitlab-token': SECRET_TOKEN, 'X-Gitlab-Token': SECRET_TOKEN }, SECRET_TOKEN],
      ['an empty secret', { 'x-gitlab-token': '' }, ''],
      ['the token as UTF-8 text, as no HTTP stack hands it over', { 'x-gitlab-token': 'clé-secrète' }, 'clé-secrète'],
      ['a token with a character that stands for no byte', { 'x-gitlab-token': 'ł' }, 'ł'],
    ])('refuses %s', async (_name, headers, secret) => {
      expect(await verifyGitlabWebhook(headers, BODY, secret)).toBe(false)
    })

    it('refuses a body of another type', async () => {
      expect(await verifyGitlabWebhook({ 'x-gitlab-token': SECRET_TOKEN }, 5 as unknown as string, SECRET_TOKEN)).toBe(false)
    })
  })

  describe('calls Web Crypto', () => {
    const replaceCrypto = useCryptoReplacement()

    it.each([
      [
        'twice to sign and once to import a key for a wrong secret token',
        { 'x-gitlab-token': 'another-secret-token' },
        SECRET_TOKEN,
        { sign: 2, importKey: 1 },
      ],
      [
        'three times to sign and twice to import a key for a wrong signature',
        signedWith({ 'webhook-id': 'msg_another' }),
        SIGNING_TOKEN,
        { sign: 3, importKey: 2 },
      ],
      ['never for a stale timestamp', signedWith({ 'webhook-timestamp': `${TIMESTAMP - 3600}` }), SIGNING_TOKEN, { sign: 0, importKey: 0 }],
    ])('%s', async (_name, headers, secret, expected) => {
      const calls = { sign: 0, importKey: 0 }
      replaceCrypto(recordingCrypto(calls))
      await verifyGitlabWebhook(headers, BODY, secret, { now: NOW })
      expect(calls).toEqual(expected)
    })
  })

  describe('through node:http', () => {
    let server: Server | undefined

    afterEach(async () => {
      await new Promise<void>((resolve) => (server === undefined ? resolve() : server.close(() => resolve())))
      server = undefined
    })

    /**
     * Sends a request with a raw header line to a loopback server and answers the headers it read.
     *
     * @param line - The header line's bytes, as a client writes them.
     * @returns The headers as Node hands them to a handler.
     */
    async function headersReceivedFor(line: Buffer): Promise<IncomingHttpHeaders> {
      const listening = createServer()
      server = listening
      const received = new Promise<IncomingHttpHeaders>((resolve) => {
        listening.on('request', (request, response) => {
          resolve(request.headers)
          response.end()
        })
      })
      await new Promise<void>((resolve) => listening.listen(0, '127.0.0.1', () => resolve()))
      const socket = connect((listening.address() as AddressInfo).port, '127.0.0.1')
      socket.on('error', () => undefined)
      socket.end(
        Buffer.concat([
          Buffer.from('POST /hook HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n'),
          line,
          Buffer.from('\r\nContent-Length: 0\r\n\r\n'),
        ])
      )
      return received
    }

    it("accepts a secret token that is not ASCII, sent as its raw UTF-8 bytes, from Node's own headers", async () => {
      const headers = await headersReceivedFor(Buffer.concat([Buffer.from('X-Gitlab-Token: '), Buffer.from('clé-secrète', 'utf8')]))
      expect(await verifyGitlabWebhook(headers, '', 'clé-secrète')).toBe(true)
    })
  })
})
