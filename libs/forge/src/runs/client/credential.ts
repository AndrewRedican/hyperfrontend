/* lint-disable workspace/lib-require-jsdoc-example */
import type { RunStateClientOptions } from './types'
import { atob } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isFinite } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { isRecord } from '../rules'

/** The headers that prove who writes, asked afresh as the token they carry nears its end. */
export type Credential = () => Promise<Readonly<Record<string, string>>>

/** A workload token the writer holds, and when it asks for another. */
interface HeldToken {
  /** The token. */
  readonly token: string
  /** When another is asked for, in milliseconds since the epoch. */
  readonly renewAt: number
}

// note: How long before its end a workload token is replaced, so no request leaves with one that ends on the way.
const RENEW_BEFORE_MS = 60000

// note: How long a token whose end cannot be read is used before another is asked for.
const UNREAD_LIFETIME_MS = 60000

/**
 * Reads when a workload token ends from the `exp` claim of its payload, without verifying it: the service verifies it.
 *
 * @param token - The token, as the CI host gave it.
 * @returns The end in milliseconds since the epoch, or null where the token holds no readable `exp`.
 */
export function tokenEnd(token: string): number | null {
  try {
    const claims: unknown = parse(atob((token.split('.')[1] as string).replace(/-/g, '+').replace(/_/g, '/')))
    const end = isRecord(claims) ? claims['exp'] : undefined
    return typeof end === 'number' && isFinite(end) ? end * 1000 : null
  } catch {
    // why: a token that is no JWT, or one whose payload is no JSON, still proves who writes; only its end is unknown
    return null
  }
}

/**
 * Builds what proves the writer to the service: a workload token of the CI host where it issues one, else the service key. There is
 * none off a CI host, and none on one that issues no token where no key was given; nothing may write then.
 *
 * @param options - The CI host, the audience and the key.
 * @param now - The clock.
 * @returns The credential, or null where nothing may write.
 */
export function credentialOf(options: RunStateClientOptions, now: () => number): Credential | null {
  const { ciHost, audience, serviceKey = null } = options
  const workloadToken = ciHost?.workloadToken ?? null
  if (ciHost === null || (workloadToken === null && serviceKey === null)) {
    return null
  }
  if (workloadToken === null) {
    return async () => ({ 'X-Api-Key': serviceKey as string })
  }
  let held: HeldToken | null = null
  return async () => {
    if (held === null || now() >= held.renewAt) {
      const token = await workloadToken(audience)
      const end = tokenEnd(token)
      held = { token, renewAt: end === null ? now() + UNREAD_LIFETIME_MS : end - RENEW_BEFORE_MS }
    }
    return { Authorization: `Bearer ${held.token}` }
  }
}
