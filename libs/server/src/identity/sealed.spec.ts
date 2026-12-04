import type { SealedFlow, SealedKind, Sealer } from './sealed'
import type { KeyRing, Session } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ringOf } from './__test-utils__/rings'
import { randomBytes } from './crypto'
import { fromBase64Url, toBase64Url, utf8Bytes } from './encoding'
import { asKeyRing } from './key-ring'
import { openFlow, openSession, openValue, sealFlow, sealSession, sealValue } from './sealed'

const SESSION: Session = {
  id: 'AAAAAAAAAAAAAAAAAAAAAA',
  issuer: 'https://issuer.example',
  subject: 'u-1',
  tenant: 'acme',
  roles: ['reader', 'admin'],
  createdAt: 1700000000000,
  rotatedAt: 1700000300000,
  expiresAt: 1700003900000,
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
  expiresAt: 1700000600000,
}

const SESSION_PAYLOAD: Readonly<Record<string, unknown>> = {
  sid: SESSION.id,
  iss: SESSION.issuer,
  sub: SESSION.subject,
  ten: SESSION.tenant,
  rol: SESSION.roles,
  cat: SESSION.createdAt,
  rat: SESSION.rotatedAt,
  exp: SESSION.expiresAt,
  gen: SESSION.epoch,
}

const FLOW_PAYLOAD: Readonly<Record<string, unknown>> = {
  fid: FLOW.id,
  iss: FLOW.issuer,
  cid: FLOW.clientId,
  st: FLOW.state,
  no: FLOW.nonce,
  cv: FLOW.verifier,
  rt: FLOW.returnTo,
  exp: FLOW.expiresAt,
}

const MALFORMED = { ok: false, reason: 'malformed' }
const UNOPENABLE = { ok: false, reason: 'unopenable' }

/**
 * Builds what a value is sealed under and bound to.
 *
 * @param cookieName - The full name of the cookie.
 * @param keys - The ring; one key `k1` when omitted.
 * @returns The ring, the cookie name and the platform's random bytes.
 */
const sealerFor = (cookieName: string, keys: KeyRing = ringOf('k1')): Sealer => ({ keys, cookieName, randomBytes })

const SESSIONS = sealerFor('__Host-session')
const FLOWS = sealerFor('__Host-sign-in')

/**
 * Changes the bytes of a sealed value and writes it again.
 *
 * @param value - The sealed value.
 * @param change - Changes the decoded bytes in place, or returns other bytes.
 * @returns The changed value.
 */
const tampered = (value: string, change: (bytes: Uint8Array) => Uint8Array | void): string => {
  const bytes = Uint8Array.from(fromBase64Url(value) as Uint8Array)
  return toBase64Url((change(bytes) as Uint8Array | undefined) ?? bytes)
}

/**
 * Flips one bit of one byte of a sealed value.
 *
 * @param value - The sealed value.
 * @param offset - The byte to change; a negative offset counts from the end.
 * @returns The changed value.
 */
const flipped = (value: string, offset: number): string =>
  tampered(value, (bytes) => {
    const at = offset < 0 ? bytes.length + offset : offset
    bytes[at] = (bytes[at] as number) ^ 1
  })

/**
 * Seals a hand-written payload as a session and opens it.
 *
 * @param protection - How the session is protected.
 * @param payload - The payload, as an object or as text.
 * @returns What opening it gave.
 */
const openedSessionPayload = async (protection: 'encrypted' | 'signed', payload: Record<string, unknown> | string): Promise<unknown> => {
  const kind: SealedKind = protection === 'signed' ? 'signed-session' : 'encrypted-session'
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
  return openSession(SESSIONS, protection, await sealValue(SESSIONS, kind, utf8Bytes(text)))
}

/**
 * Seals a hand-written payload as a flow and opens it.
 *
 * @param payload - The payload, as an object or as text.
 * @returns What opening it gave.
 */
const openedFlowPayload = async (payload: Record<string, unknown> | string): Promise<unknown> =>
  openFlow(FLOWS, await sealValue(FLOWS, 'flow', utf8Bytes(typeof payload === 'string' ? payload : JSON.stringify(payload))))

describe('the sealed format', () => {
  for (const protection of ['encrypted', 'signed'] as const) {
    it(`seals and opens a session that is ${protection}`, async () => {
      expect(await openSession(SESSIONS, protection, await sealSession(SESSIONS, protection, SESSION))).toEqual({
        ok: true,
        payload: SESSION,
        keyId: 'k1',
      })
    })

    it(`freezes an opened session that is ${protection}, and its roles`, async () => {
      const opened = await openSession(SESSIONS, protection, await sealSession(SESSIONS, protection, SESSION))
      expect(opened.ok && [Object.isFrozen(opened), Object.isFrozen(opened.payload), Object.isFrozen(opened.payload.roles)]).toEqual([
        true,
        true,
        true,
      ])
    })

    it(`seals one ${protection} session to two different values`, async () => {
      expect(await sealSession(SESSIONS, protection, SESSION)).not.toBe(await sealSession(SESSIONS, protection, SESSION))
    })

    it(`keeps the epoch of a ${protection} session`, async () => {
      const marked = { ...SESSION, epoch: 'FFFFFFFFFFFFFFFFFFFFFF' }
      const opened = await openSession(SESSIONS, protection, await sealSession(SESSIONS, protection, marked))
      expect(opened.ok && opened.payload.epoch).toBe('FFFFFFFFFFFFFFFFFFFFFF')
    })
  }

  it('seals and opens a flow', async () => {
    expect(await openFlow(FLOWS, await sealFlow(FLOWS, FLOW))).toEqual({ ok: true, payload: FLOW, keyId: 'k1' })
  })

  it('freezes an opened flow', async () => {
    const opened = await openFlow(FLOWS, await sealFlow(FLOWS, FLOW))
    expect(opened.ok && Object.isFrozen(opened.payload)).toBe(true)
  })

  it('seals one flow to two different values', async () => {
    expect(await sealFlow(FLOWS, FLOW)).not.toBe(await sealFlow(FLOWS, FLOW))
  })

  for (const [kind, byte] of [
    ['encrypted-session', 1],
    ['signed-session', 2],
    ['flow', 3],
  ] as const) {
    it(`writes version 1, kind ${byte}, the length of the key id and the key id at the head of a value of kind ${kind}`, async () => {
      const bytes = fromBase64Url(
        await sealValue(sealerFor('__Host-session', ringOf('key-2026', 'k1')), kind, utf8Bytes('{}'))
      ) as Uint8Array
      expect({ head: [...bytes.subarray(0, 3)], keyId: Buffer.from(bytes.subarray(3, 11)).toString() }).toEqual({
        head: [1, byte, 8],
        keyId: 'key-2026',
      })
    })
  }

  it('writes an encrypted value as header, salt, nonce, ciphertext and tag', async () => {
    expect(fromBase64Url(await sealValue(SESSIONS, 'encrypted-session', utf8Bytes('{}')))).toHaveLength(3 + 2 + 16 + 12 + 2 + 16)
  })

  it('writes a signed value as header, salt, payload and MAC', async () => {
    expect(fromBase64Url(await sealValue(SESSIONS, 'signed-session', utf8Bytes('{}')))).toHaveLength(3 + 2 + 16 + 2 + 32)
  })

  it('keeps the payload of a signed value readable, which is what signed means', async () => {
    const bytes = fromBase64Url(await sealSession(SESSIONS, 'signed', SESSION)) as Uint8Array
    expect(Buffer.from(bytes).toString('latin1')).toContain('"sub":"u-1"')
  })

  it('hides the payload of an encrypted value', async () => {
    const bytes = fromBase64Url(await sealSession(SESSIONS, 'encrypted', SESSION)) as Uint8Array
    expect(Buffer.from(bytes).toString('latin1')).not.toContain('u-1')
  })

  it('seals under the first key of the ring and opens under any', async () => {
    const value = await sealSession(sealerFor('__Host-session', ringOf('k2', 'k1')), 'encrypted', SESSION)
    const opened = await openSession(sealerFor('__Host-session', ringOf('k1', 'k2')), 'encrypted', value)
    expect(opened.ok && opened.keyId).toBe('k2')
  })

  it('hands back the payload bytes of a value it opened', async () => {
    const opened = await openValue(FLOWS, 'flow', await sealValue(FLOWS, 'flow', utf8Bytes('{"a":1}')))
    expect(opened.ok && Buffer.from(opened.payload).toString()).toBe('{"a":1}')
  })
})

describe('opening refuses', () => {
  it('text that is not canonical base64url', async () => {
    expect(await openSession(SESSIONS, 'encrypted', `${await sealSession(SESSIONS, 'encrypted', SESSION)}=`)).toEqual(MALFORMED)
  })

  it('an empty value', async () => {
    expect(await openSession(SESSIONS, 'encrypted', '')).toEqual(MALFORMED)
  })

  it('another version', async () => {
    const value = tampered(await sealSession(SESSIONS, 'encrypted', SESSION), (bytes) => void (bytes[0] = 2))
    expect(await openSession(SESSIONS, 'encrypted', value)).toEqual(MALFORMED)
  })

  it('another kind', async () => {
    expect(await openSession(SESSIONS, 'encrypted', await sealFlow(SESSIONS, FLOW))).toEqual(MALFORMED)
  })

  it('a session where a flow is expected', async () => {
    expect(await openFlow(FLOWS, await sealSession(FLOWS, 'encrypted', SESSION))).toEqual(MALFORMED)
  })

  it('a signed value opened as encrypted', async () => {
    expect(await openSession(SESSIONS, 'encrypted', await sealSession(SESSIONS, 'signed', SESSION))).toEqual(MALFORMED)
  })

  it('an encrypted value opened as signed', async () => {
    expect(await openSession(SESSIONS, 'signed', await sealSession(SESSIONS, 'encrypted', SESSION))).toEqual(MALFORMED)
  })

  it('a signed value whose kind byte was changed to encrypted', async () => {
    const value = tampered(await sealSession(SESSIONS, 'signed', SESSION), (bytes) => void (bytes[1] = 1))
    expect(await openSession(SESSIONS, 'encrypted', value)).toEqual(UNOPENABLE)
  })

  it('a key id of length 0', async () => {
    const value = tampered(await sealSession(SESSIONS, 'encrypted', SESSION), (bytes) => void (bytes[2] = 0))
    expect(await openSession(SESSIONS, 'encrypted', value)).toEqual(MALFORMED)
  })

  it('a key id of length 17', async () => {
    const value = tampered(await sealSession(SESSIONS, 'encrypted', SESSION), (bytes) => void (bytes[2] = 17))
    expect(await openSession(SESSIONS, 'encrypted', value)).toEqual(MALFORMED)
  })

  it('a key id longer than the value', async () => {
    expect(await openSession(SESSIONS, 'encrypted', toBase64Url(Uint8Array.from([1, 1, 9, 0x6b, 0x31])))).toEqual(MALFORMED)
  })

  it('a key id with a character outside its grammar', async () => {
    const value = tampered(await sealSession(SESSIONS, 'encrypted', SESSION), (bytes) => void (bytes[3] = 0x4b))
    expect(await openSession(SESSIONS, 'encrypted', value)).toEqual(MALFORMED)
  })

  it('a key id the ring does not hold, as an unknown key', async () => {
    const value = await sealSession(SESSIONS, 'encrypted', SESSION)
    expect(await openSession(sealerFor('__Host-session', ringOf('k2')), 'encrypted', value)).toEqual({ ok: false, reason: 'unknown-key' })
  })

  it('an encrypted body no longer than a nonce and a tag', async () => {
    const value = tampered(await sealSession(SESSIONS, 'encrypted', SESSION), (bytes) => bytes.subarray(0, 3 + 2 + 16 + 12 + 16))
    expect(await openSession(SESSIONS, 'encrypted', value)).toEqual(MALFORMED)
  })

  it('a signed body no longer than a MAC', async () => {
    const value = tampered(await sealSession(SESSIONS, 'signed', SESSION), (bytes) => bytes.subarray(0, 3 + 2 + 16 + 32))
    expect(await openSession(SESSIONS, 'signed', value)).toEqual(MALFORMED)
  })

  it('a value cut inside its salt', async () => {
    const value = tampered(await sealSession(SESSIONS, 'encrypted', SESSION), (bytes) => bytes.subarray(0, 3 + 2 + 8))
    expect(await openSession(SESSIONS, 'encrypted', value)).toEqual(MALFORMED)
  })

  for (const [part, offset] of [
    ['salt', 5],
    ['nonce', 21],
    ['ciphertext', 33],
    ['tag', -1],
  ] as const) {
    it(`an encrypted value with a changed ${part}`, async () => {
      expect(await openSession(SESSIONS, 'encrypted', flipped(await sealSession(SESSIONS, 'encrypted', SESSION), offset))).toEqual(
        UNOPENABLE
      )
    })
  }

  for (const [part, offset] of [
    ['salt', 5],
    ['payload', 21],
    ['MAC', -1],
  ] as const) {
    it(`a signed value with a changed ${part}`, async () => {
      expect(await openSession(SESSIONS, 'signed', flipped(await sealSession(SESSIONS, 'signed', SESSION), offset))).toEqual(UNOPENABLE)
    })
  }

  for (const protection of ['encrypted', 'signed'] as const) {
    it(`a session that is ${protection} under another cookie name`, async () => {
      const value = await sealSession(SESSIONS, protection, SESSION)
      expect(await openSession(sealerFor('__Host-other'), protection, value)).toEqual(UNOPENABLE)
    })

    it(`a session that is ${protection} under another key of the same id`, async () => {
      const other = asKeyRing().read(`k1:${Buffer.alloc(32, 9).toString('base64url')}`) as KeyRing
      const value = await sealSession(SESSIONS, protection, SESSION)
      expect(await openSession(sealerFor('__Host-session', other), protection, value)).toEqual(UNOPENABLE)
    })

    it(`a ${protection} payload that is not a JSON object`, async () => {
      expect(await openedSessionPayload(protection, '[1]')).toEqual(MALFORMED)
    })

    it(`a ${protection} payload that is not UTF-8 JSON at all`, async () => {
      expect(await openedSessionPayload(protection, 'sid')).toEqual(MALFORMED)
    })
  }

  it('a flow under another cookie name', async () => {
    expect(await openFlow(sealerFor('__Host-other'), await sealFlow(FLOWS, FLOW))).toEqual(UNOPENABLE)
  })

  it('a flow payload that is not a JSON object', async () => {
    expect(await openedFlowPayload('"flow"')).toEqual(MALFORMED)
  })
})

describe('a session payload', () => {
  it('opens when it has exactly the members of the format', async () => {
    expect(await openedSessionPayload('encrypted', { ...SESSION_PAYLOAD })).toEqual({ ok: true, payload: SESSION, keyId: 'k1' })
  })

  it('is refused with a member the format does not name', async () => {
    expect(await openedSessionPayload('encrypted', { ...SESSION_PAYLOAD, adm: true })).toEqual(MALFORMED)
  })

  for (const member of Object.keys(SESSION_PAYLOAD)) {
    it(`is refused without "${member}"`, async () => {
      const payload = Object.fromEntries(Object.entries(SESSION_PAYLOAD).filter(([name]) => name !== member))
      expect(await openedSessionPayload('signed', payload)).toEqual(MALFORMED)
    })

    it(`is refused with "${member}" of a wrong type`, async () => {
      const wrong = typeof SESSION_PAYLOAD[member] === 'string' ? 7 : 'x'
      expect(await openedSessionPayload('encrypted', { ...SESSION_PAYLOAD, [member]: wrong })).toEqual(MALFORMED)
    })
  }

  for (const [title, change] of [
    ['an id of 21 characters', { sid: 'A'.repeat(21) }],
    ['an id outside the alphabet', { sid: `${'A'.repeat(21)}.` }],
    ['a subject with a space', { sub: 'u 1' }],
    ['a tenant of 129 characters', { ten: 'a'.repeat(129) }],
    ['a role with a space', { rol: ['Domain Users'] }],
    ['a fractional time', { rat: 1700000300000.5 }],
    ['a negative time', { cat: -1 }],
    ['a time beyond the safe integers', { exp: 2 ** 60 }],
    ['an epoch with a space', { gen: 'a b' }],
    ['an epoch of 65 characters', { gen: 'a'.repeat(65) }],
  ] as const) {
    it(`is refused with ${title}`, async () => {
      expect(await openedSessionPayload('encrypted', { ...SESSION_PAYLOAD, ...change })).toEqual(MALFORMED)
    })
  }
})

describe('a flow payload', () => {
  it('opens when it has exactly the members of the format', async () => {
    expect(await openedFlowPayload({ ...FLOW_PAYLOAD })).toEqual({ ok: true, payload: FLOW, keyId: 'k1' })
  })

  it('is refused with a member the format does not name', async () => {
    expect(await openedFlowPayload({ ...FLOW_PAYLOAD, aud: 'reports' })).toEqual(MALFORMED)
  })

  for (const member of Object.keys(FLOW_PAYLOAD)) {
    it(`is refused without "${member}"`, async () => {
      expect(await openedFlowPayload(Object.fromEntries(Object.entries(FLOW_PAYLOAD).filter(([name]) => name !== member)))).toEqual(
        MALFORMED
      )
    })

    it(`is refused with "${member}" of a wrong type`, async () => {
      const wrong = typeof FLOW_PAYLOAD[member] === 'string' ? 7 : 'x'
      expect(await openedFlowPayload({ ...FLOW_PAYLOAD, [member]: wrong })).toEqual(MALFORMED)
    })
  }

  for (const [title, change] of [
    ['a flow id of 21 characters', { fid: 'B'.repeat(21) }],
    ['a state of 23 characters', { st: 'C'.repeat(23) }],
    ['a nonce outside the alphabet', { no: `${'D'.repeat(21)}+` }],
    ['an issuer with a space', { iss: 'https://issuer.example/a b' }],
    ['a client id of 256 characters', { cid: 'c'.repeat(256) }],
    ['a verifier of 42 characters', { cv: 'E'.repeat(42) }],
    ['a place to return to that leaves the origin', { rt: '//evil.example' }],
    ['a fractional expiry', { exp: 1700000600000.5 }],
    ['a negative expiry', { exp: -1 }],
  ] as const) {
    it(`is refused with ${title}`, async () => {
      expect(await openedFlowPayload({ ...FLOW_PAYLOAD, ...change })).toEqual(MALFORMED)
    })
  }
})
