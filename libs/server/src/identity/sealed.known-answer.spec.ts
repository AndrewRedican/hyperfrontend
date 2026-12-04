import type { SealedFlow, Sealer } from './sealed'
import type { KeyRing, Session } from './types'
import { createCipheriv, createHmac, hkdfSync } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { asKeyRing } from './key-ring'
import { openFlow, openSession, sealFlow, sealSession } from './sealed'

// note: Everything a known answer is built from is fixed here, and nothing below is computed by the code under test: only `node:crypto` builds the expected values.
const SECRET = Buffer.alloc(32, 0x07)
const SALT = Buffer.alloc(16, 0x01)
const NONCE = Buffer.alloc(12, 0x02)
const KEYS = asKeyRing().read(`k1:${SECRET.toString('base64url')}`) as KeyRing

const SESSION: Session = {
  id: 'AAAAAAAAAAAAAAAAAAAAAA',
  issuer: 'https://issuer.example',
  subject: 'u-1',
  tenant: 'acme',
  roles: ['reader'],
  createdAt: 1800000000000,
  rotatedAt: 1800000000000,
  expiresAt: 1800003600000,
  epoch: '',
}

const FLOW: SealedFlow = {
  id: 'BBBBBBBBBBBBBBBBBBBBBB',
  issuer: 'https://issuer.example',
  clientId: 'reports',
  state: 'CCCCCCCCCCCCCCCCCCCCCC',
  nonce: 'DDDDDDDDDDDDDDDDDDDDDD',
  verifier: 'E'.repeat(43),
  returnTo: '/reports?page=2',
  expiresAt: 1800000600000,
}

const SESSION_JSON =
  '{"sid":"AAAAAAAAAAAAAAAAAAAAAA","iss":"https://issuer.example","sub":"u-1","ten":"acme","rol":["reader"],"cat":1800000000000,"rat":1800000000000,"exp":1800003600000,"gen":""}'
const FLOW_JSON = `{"fid":"BBBBBBBBBBBBBBBBBBBBBB","iss":"https://issuer.example","cid":"reports","st":"CCCCCCCCCCCCCCCCCCCCCC","no":"DDDDDDDDDDDDDDDDDDDDDD","cv":"${'E'.repeat(43)}","rt":"/reports?page=2","exp":1800000600000}`

// note: The values of format 1 for the inputs above. A change to any of them is a change of the format, which takes a new version byte and never a new answer here.
const ENCRYPTED_SESSION =
  'AQECazEBAQEBAQEBAQEBAQEBAQEBAgICAgICAgICAgIC-w-swzGVVYKXvAweHNYkYzd6J5IwOaKhw-o7jOpPBnDu6CLjWtoBCVmVVDzgrMYsgucC5hpJCdJmzVOn8lJ-x3eSL0ygqOij3wD7NPhuGZ0RhFyOgABg-k0PWN0L8LtQ2yM2xQAOF97ir60UV9DelypcUeUhoI8Esr1C1iHz2KJmWL9VwQuhM5xr1vcxlP6p_I9ixUNdFNwBdDYi7Ccr0aHe3VdaY1s5g434W6BqgkrpJ_gNbKaaI28XgNuGTQ'
const SIGNED_SESSION =
  'AQICazEBAQEBAQEBAQEBAQEBAQEBeyJzaWQiOiJBQUFBQUFBQUFBQUFBQUFBQUFBQUFBIiwiaXNzIjoiaHR0cHM6Ly9pc3N1ZXIuZXhhbXBsZSIsInN1YiI6InUtMSIsInRlbiI6ImFjbWUiLCJyb2wiOlsicmVhZGVyIl0sImNhdCI6MTgwMDAwMDAwMDAwMCwicmF0IjoxODAwMDAwMDAwMDAwLCJleHAiOjE4MDAwMDM2MDAwMDAsImdlbiI6IiJ9ite28pYYOBtLNdf6BiDiOyoqvOOMVwZNXfWTIv-4drU'
const SEALED_FLOW =
  'AQMCazEBAQEBAQEBAQEBAQEBAQEBAgICAgICAgICAgIC-w-5wzGVVYKUvw8dH9UnYDR5JJEzOqGiwOk4j-lMBnDu6CLjWtoBCVmVVDzgrMYsgucC5hpJCdJmzVOn8lJ-x2eOKUygqO_rnk2lYv8pW51Y0h_XzyYBlSw-dPJqiaMx6gUU4iY_dsCNzo1XD9CKyTBWQ5FV1Ptwxsk2okmV7odWPsEgvX_VR-h5yuVi0uyj8uhC-HY6a6h8AUNXmVFYpNSrqCIzBHkZqOqHPMdSj3-QxzY2V0ysTu6B52sku1aG0zm0rKmpoeSyjA1MT7X_PGozuVWLTqd72liAI-3KNvXibe0TGdTdCTn3OoR6mECKaiwIG8S7NKp6'

/**
 * Stands in for the source of random bytes: sixteen bytes of `0x01` when a salt is asked for, twelve of `0x02` when a nonce is.
 *
 * @param length - How many bytes are asked for.
 * @returns The salt or the nonce of every known answer.
 */
const fixedBytes = (length: number): Uint8Array => (length === SALT.length ? SALT : NONCE)

/**
 * Builds what a known answer is sealed under.
 *
 * @param cookieName - The full name of the cookie.
 * @returns The ring of one key `k1`, the cookie name and the fixed bytes.
 */
const sealerFor = (cookieName: string): Sealer => ({ keys: KEYS, cookieName, randomBytes: fixedBytes })

/**
 * Writes the header of a value: the version 1, the kind, the length of the key id, the key id `k1` and the salt.
 *
 * @param kind - The kind byte: 1 for an encrypted session, 2 for a signed one, 3 for a flow.
 * @returns The bytes from the version through the salt.
 */
const headerOf = (kind: number): Buffer => Buffer.concat([Buffer.from([1, kind, 2]), Buffer.from('k1'), SALT])

/**
 * Writes the data a value is bound to: its header, one byte holding the length of the cookie's name, then the name.
 *
 * @param kind - The kind byte.
 * @param cookieName - The full name of the cookie.
 * @returns The associated data of the encryption, and the prefix of what the MAC covers.
 */
const boundTo = (kind: number, cookieName: string): Buffer =>
  Buffer.concat([headerOf(kind), Buffer.from([cookieName.length]), Buffer.from(cookieName)])

/**
 * Derives a key of 32 bytes for one purpose: HKDF-SHA-256 over the ring secret and the salt.
 *
 * @param purpose - The label of the purpose.
 * @returns The 32 bytes derived.
 */
const keyFor = (purpose: string): Buffer => Buffer.from(hkdfSync('sha256', SECRET, SALT, purpose, 32))

/**
 * Seals a payload as format 1 writes an encrypted kind: AES-256-GCM under the key of the purpose `seal`, with the bound data as associated data,
 * written as header, nonce, ciphertext and tag.
 *
 * @param kind - The kind byte.
 * @param cookieName - The full name of the cookie.
 * @param json - The payload.
 * @returns The cookie's value.
 */
const encrypted = (kind: number, cookieName: string, json: string): string => {
  const cipher = createCipheriv('aes-256-gcm', keyFor('hyperfrontend/identity/v1/seal'), NONCE)
  cipher.setAAD(boundTo(kind, cookieName))
  const sealed = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()])
  return Buffer.concat([headerOf(kind), NONCE, sealed, cipher.getAuthTag()]).toString('base64url')
}

/**
 * Signs a payload as format 1 writes the signed kind: HMAC-SHA-256 under the key of the purpose `mac`, over the bound data and the payload,
 * written as header, payload and code.
 *
 * @param cookieName - The full name of the cookie.
 * @param json - The payload.
 * @returns The cookie's value.
 */
const signed = (cookieName: string, json: string): string => {
  const code = createHmac('sha256', keyFor('hyperfrontend/identity/v1/mac'))
    .update(Buffer.concat([boundTo(2, cookieName), Buffer.from(json)]))
    .digest()
  return Buffer.concat([headerOf(2), Buffer.from(json), code]).toString('base64url')
}

describe('sealed format 1, held to its definition by known answers', () => {
  it('builds the known encrypted session from the definition alone', () => {
    expect(encrypted(1, '__Host-session', SESSION_JSON)).toBe(ENCRYPTED_SESSION)
  })

  it('seals an encrypted session to exactly the known answer', async () => {
    expect(await sealSession(sealerFor('__Host-session'), 'encrypted', SESSION)).toBe(ENCRYPTED_SESSION)
  })

  it('opens the known encrypted session', async () => {
    expect(await openSession(sealerFor('__Host-session'), 'encrypted', ENCRYPTED_SESSION)).toEqual({
      ok: true,
      payload: SESSION,
      keyId: 'k1',
    })
  })

  it('builds the known signed session from the definition alone', () => {
    expect(signed('__Host-session', SESSION_JSON)).toBe(SIGNED_SESSION)
  })

  it('seals a signed session to exactly the known answer', async () => {
    expect(await sealSession(sealerFor('__Host-session'), 'signed', SESSION)).toBe(SIGNED_SESSION)
  })

  it('opens the known signed session', async () => {
    expect(await openSession(sealerFor('__Host-session'), 'signed', SIGNED_SESSION)).toEqual({ ok: true, payload: SESSION, keyId: 'k1' })
  })

  it('builds the known flow from the definition alone', () => {
    expect(encrypted(3, '__Host-sign-in', FLOW_JSON)).toBe(SEALED_FLOW)
  })

  it('seals a flow to exactly the known answer', async () => {
    expect(await sealFlow(sealerFor('__Host-sign-in'), FLOW)).toBe(SEALED_FLOW)
  })

  it('opens the known flow', async () => {
    expect(await openFlow(sealerFor('__Host-sign-in'), SEALED_FLOW)).toEqual({ ok: true, payload: FLOW, keyId: 'k1' })
  })
})
