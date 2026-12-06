import type { IdentityContext, IdentityStore, Principal, Session, SessionById, SessionsOfCaller } from './types'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { httpError } from '../service/http-error'
import { isRandomId, sha256 } from './crypto'
import { hasExactly, toBase64Url } from './encoding'
import { identityKey, isToken } from './principal'

/** How sessions end before their time: one by its id, or every session of a caller by a marker the caller's sessions must carry. */
export interface SessionRevocation {
  /** Whether a store was given, without which nothing can be revoked. */
  readonly revocable: boolean
  /** The caller's marker as it is now, which a new session carries as its epoch: empty without a store or before any revocation of the caller. Rejects with 503 when the store cannot be reached. */
  epoch(who: SessionsOfCaller, context: IdentityContext): Promise<string>
  /** Whether a session was revoked by its id, or carries another marker than its caller's present one. Always `false` without a store. Rejects with 503 when the store cannot be reached. */
  isRevoked(session: Session, context: IdentityContext): Promise<boolean>
  /** Revokes one session by its id, or every session of a caller issued so far. Rejects with a `TypeError` without a store or for a target that is neither shape, with 503 when the store cannot be reached. */
  revoke(target: SessionById | SessionsOfCaller, context: IdentityContext): Promise<void>
}

/** One entry a revocation writes. */
interface RevocationEntry {
  /** The store key. */
  readonly key: string
  /** The value under it. */
  readonly value: string
}

// note: The most characters of an issuer and of a subject.
const LONGEST_NAME = 255

// note: How many random bytes make a marker: 22 characters of base64url.
const MARKER_BYTES = 16

// why: The longest lifetime a store entry may have, thirty days and a minute, which is longer than any session lives under any option on any replica. A lifetime taken from this instance's own options would be wrong for a session another replica sealed under a larger one.
// why: The minute is the margin for clocks that disagree. A store counts a lifetime as a duration on one clock, so only the replica that sealed a session and the one that reads it can differ, and the built-in stores serve one machine, whose processes read one clock.
const ENTRY_LIFETIME = 2592060000

/**
 * Names the store key that holds a caller's marker. The caller is digested, so the key holds nothing of the subject as text and fits a store's key alphabet whatever the subject holds.
 * The key carries no tenant: revoking a caller ends that caller's sessions in every tenant.
 *
 * @param prefix - What every store key of this instance starts with.
 * @param who - The caller's issuer and subject.
 * @returns `<prefix>:gen:<base64url of the SHA-256 of the identity key>`.
 */
function callerKey(prefix: string, who: SessionsOfCaller): string {
  return `${prefix}:gen:${toBase64Url(sha256(identityKey(who as Principal)))}`
}

/**
 * Reads the target of a revocation and names the entry that revokes it. The two shapes mean different things, so nothing is guessed:
 * an object whose own members are exactly `id` names one session, one whose own members are exactly `issuer` and `subject` names a caller, and anything else is refused.
 *
 * @param prefix - What every store key of this instance starts with.
 * @param target - What was handed in as the target, which no compiler need have seen.
 * @param randomBytes - Where a caller's fresh marker comes from.
 * @returns The entry to write, or `null` for a target that is neither shape or throws while it is read.
 */
function entryFor(prefix: string, target: unknown, randomBytes: (length: number) => Uint8Array): RevocationEntry | null {
  try {
    const members = target as Record<string, unknown>
    const { id, issuer, subject } = members
    if (hasExactly(members, ['id']) && isRandomId(id)) {
      return { key: `${prefix}:sid:${id}`, value: '1' }
    }
    return hasExactly(members, ['issuer', 'subject']) && isToken(issuer, LONGEST_NAME) && isToken(subject, LONGEST_NAME)
      ? { key: callerKey(prefix, { issuer, subject }), value: toBase64Url(randomBytes(MARKER_BYTES)) }
      : null
  } catch {
    // why: a target that cannot be read names nothing, and its error is not the caller's to read
    return null
  }
}

/**
 * Builds the revocation of cookie sessions over a store. Without a store a session ends at its expiry or when its key leaves the ring.
 * With one, a session is revoked by its id under `<prefix>:sid:<id>`, and every session of a caller by a fresh random marker under a key derived from the caller:
 * a session issued before the marker was written carries an older one, or none, and is refused; one issued after carries it and passes, and still passes once the entry has expired,
 * because an absent entry refuses nobody. No clock is compared, so two instances whose clocks or options differ agree on who is revoked.
 * Both entries are written with the longest lifetime a store entry may have, thirty days and one minute on the store's clock, which is the longest absolute lifetime of a session and a margin of one minute. A store that rejects is reported as `identity-store-failed` with the store's own error and becomes 503 `identity-unavailable`:
 * a rejection is never read as "absent", so a session is never accepted because the store could not be asked.
 *
 * @param store - The store, or `null` when sessions are not revocable.
 * @param prefix - What every store key of this instance starts with.
 * @param randomBytes - Where a caller's fresh marker comes from.
 * @returns The frozen revocation.
 *
 * @example Ending every session of a caller who was removed
 * ```typescript
 * const revocation = createRevocation(store, 'identity', randomBytes)
 * await revocation.revoke({ issuer: 'https://issuer.example', subject: 'u-1' }, context)
 * await revocation.isRevoked(session, context) // true for every session of that caller issued before this line, in whichever tenant
 * ```
 */
export function createRevocation(
  store: IdentityStore | null,
  prefix: string,
  randomBytes: (length: number) => Uint8Array
): SessionRevocation {
  /**
   * Awaits the store and turns its rejection into the outage it is.
   *
   * @param context - The context the failure is reported through.
   * @param call - Calls the store.
   * @returns What the store resolved with.
   */
  const asked = async <Value>(context: IdentityContext, call: () => Promise<Value>): Promise<Value> => {
    try {
      return await call()
    } catch (error) {
      context.report('identity-store-failed', error)
      throw httpError(503, 'identity-unavailable')
    }
  }
  return freeze({
    revocable: store !== null,
    epoch: async (who: SessionsOfCaller, context: IdentityContext): Promise<string> =>
      store === null ? '' : ((await asked(context, () => store.get(callerKey(prefix, who)))) ?? ''),
    isRevoked: async (session: Session, context: IdentityContext): Promise<boolean> => {
      if (store === null) {
        return false
      }
      const [spent, marker] = await asked<readonly (string | null)[]>(context, () =>
        promiseAll([store.get(`${prefix}:sid:${session.id}`), store.get(callerKey(prefix, session))])
      )
      // why: only `null` says "absent"; an id that is there in any form is revoked, and so is a session whose marker is not the caller's present one
      return spent !== null || (marker !== null && marker !== session.epoch)
    },
    revoke: async (target: SessionById | SessionsOfCaller, context: IdentityContext): Promise<void> => {
      if (store === null) {
        throw createTypeError('revoke: sessions built without a store cannot be revoked.')
      }
      const entry = entryFor(prefix, target, randomBytes)
      if (entry === null) {
        throw createTypeError('revoke: the target must be { id } or { issuer, subject }, and nothing else.')
      }
      await asked(context, () => store.set(entry.key, entry.value, { ttlMs: ENTRY_LIFETIME }))
    },
  })
}
