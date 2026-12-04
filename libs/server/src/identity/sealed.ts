import type { KeyRing, Session } from './types'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { mac, macKey, macVerifies, openBytes, sealBytes, sealingKey } from './crypto'
import { fromBase64Url, hasExactly, readJsonObject, toBase64Url, utf8Bytes } from './encoding'
import { isKeyId, isReturnPath } from './options'
import { checkSessionSubject, isToken } from './principal'

/** What a sealed value holds: a session that is encrypted, a session that is only signed, or a sign-in in progress, which is always encrypted. */
export type SealedKind = 'encrypted-session' | 'signed-session' | 'flow'

/** Why a sealed value was not opened. `unknown-key` is the one reason that says nothing against the value: another replica may hold the key. */
export type SealFailure = 'malformed' | 'unknown-key' | 'unopenable'

/** What a value is sealed under and bound to. */
export interface Sealer {
  /** The ring: the first key seals, every key opens. */
  readonly keys: KeyRing
  /** The full name of the cookie the value travels in. A sealed value cannot move to a cookie of another name. */
  readonly cookieName: string
  /** Where the salt and the nonce of each value come from. */
  readonly randomBytes: (length: number) => Uint8Array
}

/** A sign-in in progress, as the flow cookie holds it between the redirect to the provider and its answer. */
export interface SealedFlow {
  /** The flow's id: 22 base64url characters. It becomes a store key when a flow is single use. */
  readonly id: string
  /** The issuer of the provider the flow was begun at. */
  readonly issuer: string
  /** The client id the flow was begun with. */
  readonly clientId: string
  /** The state the provider must send back: 22 base64url characters. */
  readonly state: string
  /** The nonce the id token must carry: 22 base64url characters. */
  readonly nonce: string
  /** The PKCE verifier: 43 base64url characters. */
  readonly verifier: string
  /** The path the browser is sent to after sign-in. */
  readonly returnTo: string
  /** Unix milliseconds after which the flow is refused. */
  readonly expiresAt: number
}

/** A sealed value that opened, with the id of the key it was sealed under. */
export interface OpenedSeal<Payload> {
  /** Marks the outcome. */
  readonly ok: true
  /** What the value held, checked and frozen. */
  readonly payload: Payload
  /** The id of the ring key the value was sealed under; a value under a key that is no longer the first is due for re-sealing. */
  readonly keyId: string
}

/** A sealed value that did not open. */
export interface RefusedSeal {
  /** Marks the outcome. */
  readonly ok: false
  /** The first check that failed. */
  readonly reason: SealFailure
}

// note: Byte 0 of every value: the format version. A change to the format is a new number, read beside this one until its cookies have expired.
const VERSION = 1

// note: Byte 1 of a value: one byte tells the kinds apart, and a value of another kind is refused, never downgraded.
const KIND_BYTES: Readonly<Record<SealedKind, number>> = freeze({ 'encrypted-session': 1, 'signed-session': 2, flow: 3 })

// note: The purposes the two keys are derived for, bound into each key by HKDF.
const SEAL_INFO = 'hyperfrontend/identity/v1/seal'
const MAC_INFO = 'hyperfrontend/identity/v1/mac'

// note: The lengths of the format's fixed parts, in bytes.
const SALT_BYTES = 16
const NONCE_BYTES = 12
const TAG_BYTES = 16
const MAC_BYTES = 32

// note: Ids, states and nonces are 16 random bytes and a verifier 32, written as base64url.
const ID = /^[A-Za-z0-9_-]{22}$/
const VERIFIER = /^[A-Za-z0-9_-]{43}$/

// note: The members of each payload, in the order they are written.
const SESSION_MEMBERS: readonly string[] = freeze(['sid', 'iss', 'sub', 'ten', 'rol', 'cat', 'rat', 'exp', 'gen'])
const FLOW_MEMBERS: readonly string[] = freeze(['fid', 'iss', 'cid', 'st', 'no', 'cv', 'rt', 'exp'])

/**
 * Builds the refusal of a value that did not open.
 *
 * @param reason - The first check that failed.
 * @returns The frozen refusal.
 */
function refused(reason: SealFailure): RefusedSeal {
  return freeze({ ok: false, reason })
}

/**
 * Builds the data a value is bound to: its header through the salt, then one byte holding the length of the cookie's full name, then the name.
 * It is the associated data of the encryption and the prefix of the MAC's input.
 *
 * @param header - The value's bytes from the version through the salt.
 * @param cookieName - The full name of the cookie the value travels in.
 * @returns The bytes the tag or the MAC covers beside the payload.
 */
function boundData(header: Uint8Array, cookieName: string): Uint8Array {
  return Buffer.concat([header, Buffer.from([cookieName.length]), utf8Bytes(cookieName)])
}

/**
 * Seals payload bytes as one kind of value, under the ring's first key and bound to the cookie's name: format version 1.
 * The value is the base64url of the version, the kind, the key id with its length, a random salt and the body:
 * a random nonce, the AES-256-GCM ciphertext and its tag for an encrypted kind, the payload and its HMAC-SHA-256 for the signed one.
 * Each value gets a key of its own, derived from the ring secret and the salt, so the random-nonce limit of AES-GCM under one key is never approached.
 *
 * @param sealer - The ring, the cookie's full name and the source of random bytes.
 * @param kind - What the value holds.
 * @param payload - The bytes to seal, at least one.
 * @returns The cookie's value.
 *
 * @example Sealing bytes as a flow and reading the header back
 * ```typescript
 * const value = await sealValue({ keys, cookieName: '__Host-sign-in', randomBytes }, 'flow', utf8Bytes('{"fid":"..."}'))
 * fromBase64Url(value)?.subarray(0, 2) // <01 03>: version 1, a sign-in flow
 * ```
 */
export async function sealValue(sealer: Sealer, kind: SealedKind, payload: Uint8Array): Promise<string> {
  const keyId = sealer.keys.ids[0] as string
  const secret = sealer.keys.reveal(keyId) as Uint8Array
  const salt = sealer.randomBytes(SALT_BYTES)
  const header = Buffer.concat([Buffer.from([VERSION, KIND_BYTES[kind], keyId.length]), utf8Bytes(keyId), salt])
  const bound = boundData(header, sealer.cookieName)
  if (kind === 'signed-session') {
    const code = await mac(await macKey(secret, salt, MAC_INFO), Buffer.concat([bound, payload]))
    return toBase64Url(Buffer.concat([header, payload, code]))
  }
  const nonce = sealer.randomBytes(NONCE_BYTES)
  const sealed = await sealBytes(await sealingKey(secret, salt, SEAL_INFO), nonce, bound, payload)
  return toBase64Url(Buffer.concat([header, nonce, sealed]))
}

/**
 * Opens the body of a value whose header was read and whose key the ring holds.
 *
 * @param kind - What the value must hold.
 * @param secret - The ring secret under the value's key id.
 * @param header - The value's bytes from the version through the salt.
 * @param body - The bytes after the salt.
 * @param cookieName - The full name of the cookie the value came in.
 * @returns The payload bytes, or `null` when the tag or the MAC does not verify.
 */
async function openBody(
  kind: SealedKind,
  secret: Uint8Array,
  header: Uint8Array,
  body: Uint8Array,
  cookieName: string
): Promise<Uint8Array | null> {
  const salt = header.subarray(header.length - SALT_BYTES)
  const bound = boundData(header, cookieName)
  if (kind === 'signed-session') {
    const payload = body.subarray(0, body.length - MAC_BYTES)
    const verifies = await macVerifies(await macKey(secret, salt, MAC_INFO), body.subarray(payload.length), Buffer.concat([bound, payload]))
    return verifies ? payload : null
  }
  return openBytes(await sealingKey(secret, salt, SEAL_INFO), body.subarray(0, NONCE_BYTES), bound, body.subarray(NONCE_BYTES))
}

/**
 * Opens a value of format version 1 and returns its payload bytes. It refuses, in this order: text that is not canonical base64url,
 * a version that is not 1 or a kind that is not the one asked for, and a key id of a wrong length or shape (`malformed`);
 * an id the ring does not hold (`unknown-key`); a body too short for its kind (`malformed`); a tag or a MAC that does not verify (`unopenable`).
 * Nothing of the payload is parsed before it is authenticated.
 *
 * @param sealer - The ring and the full name of the cookie the value came in.
 * @param kind - What the value must hold. A signed value is not opened as an encrypted one, nor the reverse.
 * @param value - The cookie's value.
 * @returns The payload bytes and the key id, or the first check that failed.
 *
 * @example Telling a key another replica holds from a forged value
 * ```typescript
 * await openValue({ keys: withoutKey, cookieName, randomBytes }, 'flow', value) // { ok: false, reason: 'unknown-key' }
 * await openValue({ keys, cookieName: '__Host-other', randomBytes }, 'flow', value) // { ok: false, reason: 'unopenable' }
 * ```
 */
export async function openValue(sealer: Sealer, kind: SealedKind, value: string): Promise<OpenedSeal<Uint8Array> | RefusedSeal> {
  const bytes = fromBase64Url(value) ?? Buffer.alloc(0)
  const idLength = bytes[2] as number
  const keyId = Buffer.from(bytes.subarray(3, 3 + idLength)).toString('latin1')
  if (bytes[0] !== VERSION || bytes[1] !== KIND_BYTES[kind] || keyId.length !== idLength || !isKeyId(keyId)) {
    return refused('malformed')
  }
  const secret = sealer.keys.reveal(keyId)
  if (secret === undefined) {
    return refused('unknown-key')
  }
  const header = bytes.subarray(0, 3 + idLength + SALT_BYTES)
  const body = bytes.subarray(header.length)
  if (body.length <= (kind === 'signed-session' ? MAC_BYTES : NONCE_BYTES + TAG_BYTES)) {
    return refused('malformed')
  }
  const payload = await openBody(kind, secret, header, body, sealer.cookieName)
  return payload === null ? refused('unopenable') : freeze({ ok: true, payload, keyId })
}

/**
 * Seals a session into the value of its cookie: the payload is UTF-8 JSON with exactly the members `sid`, `iss`, `sub`, `ten`, `rol`, `cat`, `rat`, `exp` and `gen`, in that order.
 *
 * @param sealer - The ring, the session cookie's full name and the source of random bytes.
 * @param protection - `'encrypted'` hides what the session holds; `'signed'` only keeps it from being changed.
 * @param session - The session to seal, already checked by its maker.
 * @returns The cookie's value.
 *
 * @example Sealing a session and opening it again
 * ```typescript
 * const sealer = { keys, cookieName: '__Host-session', randomBytes }
 * const value = await sealSession(sealer, 'encrypted', session)
 * await openSession(sealer, 'encrypted', value) // { ok: true, payload: session, keyId: 'k1' }
 * ```
 */
export function sealSession(sealer: Sealer, protection: 'encrypted' | 'signed', session: Session): Promise<string> {
  const payload = {
    sid: session.id,
    iss: session.issuer,
    sub: session.subject,
    ten: session.tenant,
    rol: session.roles,
    cat: session.createdAt,
    rat: session.rotatedAt,
    exp: session.expiresAt,
    gen: session.epoch,
  }
  return sealValue(sealer, protection === 'signed' ? 'signed-session' : 'encrypted-session', utf8Bytes(stringify(payload)))
}

/**
 * Reads the payload of a session that was authenticated.
 *
 * @param members - The parsed payload, or `null` when the bytes were no JSON object.
 * @returns A frozen session, or `null` unless the payload has exactly the members of a session, each of its type and within its bounds.
 */
function readSession(members: Record<string, unknown> | null): Session | null {
  if (members === null || !hasExactly(members, SESSION_MEMBERS)) {
    return null
  }
  const { sid, iss, sub, ten, rol, cat, rat, exp, gen } = members
  const who = checkSessionSubject({ issuer: iss, subject: sub, tenant: ten, roles: rol })
  const sound =
    who !== null &&
    typeof sid === 'string' &&
    ID.test(sid) &&
    [cat, rat, exp].every((time) => isSafeInteger(time) && (time as number) >= 0) &&
    (gen === '' || isToken(gen, 64))
  return sound
    ? freeze({ id: sid, ...who, createdAt: cat as number, rotatedAt: rat as number, expiresAt: exp as number, epoch: gen as string })
    : null
}

/**
 * Opens the value of a session cookie. Beyond the checks of {@link openValue}, the payload must be a JSON object with exactly the members of a session,
 * each of its type and within its bounds, or the value is `malformed`: a member the format does not name is a refusal, not something to skip.
 *
 * @param sealer - The ring and the session cookie's full name.
 * @param protection - The protection this instance writes; a cookie of the other kind is refused.
 * @param value - The cookie's value.
 * @returns The session, frozen, and the key id, or the first check that failed.
 *
 * @example Refusing a signed cookie where sessions are encrypted
 * ```typescript
 * const signed = await sealSession(sealer, 'signed', session)
 * await openSession(sealer, 'encrypted', signed) // { ok: false, reason: 'malformed' }
 * ```
 */
export async function openSession(
  sealer: Sealer,
  protection: 'encrypted' | 'signed',
  value: string
): Promise<OpenedSeal<Session> | RefusedSeal> {
  const opened = await openValue(sealer, protection === 'signed' ? 'signed-session' : 'encrypted-session', value)
  // how: the repository compiles without strict null checks, where only a comparison narrows a boolean mark
  if (opened.ok === false) {
    return opened
  }
  const session = readSession(readJsonObject(opened.payload))
  return session === null ? refused('malformed') : freeze({ ok: true, payload: session, keyId: opened.keyId })
}

/**
 * Seals a sign-in in progress into the value of the flow cookie: the payload is UTF-8 JSON with exactly the members `fid`, `iss`, `cid`, `st`, `no`, `cv`, `rt` and `exp`, in that order.
 * A flow is always encrypted, since it holds the PKCE verifier.
 *
 * @param sealer - The ring, the flow cookie's full name and the source of random bytes.
 * @param flow - The flow to seal.
 * @returns The cookie's value.
 *
 * @example Sealing the flow a sign-in begins with
 * ```typescript
 * const value = await sealFlow({ keys, cookieName: '__Host-sign-in', randomBytes }, flow)
 * ```
 */
export function sealFlow(sealer: Sealer, flow: SealedFlow): Promise<string> {
  const payload = {
    fid: flow.id,
    iss: flow.issuer,
    cid: flow.clientId,
    st: flow.state,
    no: flow.nonce,
    cv: flow.verifier,
    rt: flow.returnTo,
    exp: flow.expiresAt,
  }
  return sealValue(sealer, 'flow', utf8Bytes(stringify(payload)))
}

/**
 * Reads the payload of a flow that was authenticated.
 *
 * @param members - The parsed payload, or `null` when the bytes were no JSON object.
 * @returns A frozen flow, or `null` unless the payload has exactly the members of a flow, each of its type and shape.
 */
function readFlow(members: Record<string, unknown> | null): SealedFlow | null {
  if (members === null || !hasExactly(members, FLOW_MEMBERS)) {
    return null
  }
  const { fid, iss, cid, st, no, cv, rt, exp } = members
  const sound =
    [fid, st, no].every((id) => typeof id === 'string' && ID.test(id)) &&
    isToken(iss, 255) &&
    isToken(cid, 255) &&
    typeof cv === 'string' &&
    VERIFIER.test(cv) &&
    isReturnPath(rt) &&
    isSafeInteger(exp) &&
    (exp as number) >= 0
  return sound
    ? freeze({ id: fid, issuer: iss, clientId: cid, state: st, nonce: no, verifier: cv, returnTo: rt, expiresAt: exp } as SealedFlow)
    : null
}

/**
 * Opens the value of a flow cookie. Beyond the checks of {@link openValue}, the payload must be a JSON object with exactly the members of a flow,
 * each of its type and shape, or the value is `malformed`.
 *
 * @param sealer - The ring and the flow cookie's full name.
 * @param value - The cookie's value.
 * @returns The flow, frozen, and the key id, or the first check that failed.
 *
 * @example Opening the flow a callback came back with
 * ```typescript
 * const opened = await openFlow({ keys, cookieName: '__Host-sign-in', randomBytes }, value)
 * if (opened.ok) opened.payload.state // the state the provider must have sent back
 * ```
 */
export async function openFlow(sealer: Sealer, value: string): Promise<OpenedSeal<SealedFlow> | RefusedSeal> {
  const opened = await openValue(sealer, 'flow', value)
  // how: the repository compiles without strict null checks, where only a comparison narrows a boolean mark
  if (opened.ok === false) {
    return opened
  }
  const flow = readFlow(readJsonObject(opened.payload))
  return flow === null ? refused('malformed') : freeze({ ok: true, payload: flow, keyId: opened.keyId })
}
