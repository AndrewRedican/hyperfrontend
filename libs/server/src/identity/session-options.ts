import type { ServiceClock } from '../service/clock'
import type { CookieShape } from './cookies'
import type { IdentityStore, KeyRing, SameSite } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { checkOptions, integerProblems, isIntegerBetween } from '../service/option-checks'
import { cookieName } from './cookies'
import { keyRingProblems } from './key-ring'
import { clockProblems, isName } from './options'

/** What cookie sessions are built with. */
export interface SessionsOptions {
  /** The keys cookies are sealed under. The first is the one new cookies use. The ring is this service's alone. A ring built by hand is held to what `asKeyRing()` reads: under every id a secret of its own of 32 to 64 bytes. */
  readonly keys: KeyRing
  /** The cookie's name without its prefix: `[a-z][a-z0-9-]{0,31}`, `session` when omitted. */
  readonly name?: string
  /** `'encrypted'` when omitted. */
  readonly protection?: 'encrypted' | 'signed'
  /**
   * `'lax'` when omitted. With `'strict'` a sign-in ends on a page and not on a redirect, and the sign-in route of `sessionRoutes` honours `return_to`
   * only for a request whose `Sec-Fetch-Site` header is `same-origin` or `none`: a sign-in begun from a link on another site, or by a client that sends no such header, ends on `/`.
   */
  readonly sameSite?: SameSite
  /** How long a session lives without a rotation, 3600000 when omitted. */
  readonly idleMs?: number
  /** How long a session lives at most, counted from sign-in, 43200000 when omitted. */
  readonly absoluteMs?: number
  /** The age of a cookie at which it is due for rotation, 300000 when omitted. */
  readonly rotateAfterMs?: number
  /**
   * `true` drops `Secure` and the `__Host-` prefix, for plain http on a loopback host in development, and belongs nowhere else:
   * without `Secure` a browser sends the cookie over plain http, and without the prefix a sibling subdomain can set one of the same name.
   * Sessions are given no address to hold the switch to, so derive it from the value the provider's `insecure` comes from: `createIdentityProvider` refuses `true` unless its `redirectUri` is `http` on a loopback host.
   * `false` when omitted.
   */
  readonly insecure?: boolean
  /** Makes sessions revocable. From the store entry: `tenantTextStore(store, tenant)`. */
  readonly store?: IdentityStore
  /** The prefix of every key written to the store: `[a-z][a-z0-9-]{0,31}`, `identity` when omitted. */
  readonly storePrefix?: string
}

/** The options of cookie sessions with every default filled in. */
export interface SessionSettings {
  /** The ring cookies are sealed under. */
  readonly keys: KeyRing
  /** The cookie's full name, its `SameSite` and whether it is for plain http. */
  readonly shape: CookieShape
  /** Whether a cookie hides what it holds or only keeps it from being changed. */
  readonly protection: 'encrypted' | 'signed'
  /** How long a session lives without a rotation, in milliseconds. */
  readonly idleMs: number
  /** How long a session lives at most, in milliseconds. */
  readonly absoluteMs: number
  /** The age at which a cookie is due for rotation, in milliseconds. */
  readonly rotateAfterMs: number
  /** The store that makes sessions revocable, or `null` when none was given. */
  readonly store: IdentityStore | null
  /** What every store key starts with. */
  readonly storePrefix: string
}

// note: The defaults of the three lifetimes, in milliseconds: an hour idle, twelve hours at most, a rotation every five minutes.
const DEFAULT_IDLE = 3600000
const DEFAULT_ABSOLUTE = 43200000
const DEFAULT_ROTATE_AFTER = 300000

// note: The fixed bounds of the three lifetimes, in milliseconds. The longest absolute lifetime is thirty days, a minute below the longest a store entry lives.
const SHORTEST_LIFETIME = 60000
const LONGEST_ABSOLUTE = 2592000000
const SHORTEST_ROTATE_AFTER = 1000

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze([
  'keys',
  'name',
  'protection',
  'sameSite',
  'idleMs',
  'absoluteMs',
  'rotateAfterMs',
  'insecure',
  'store',
  'storePrefix',
])

// note: The three functions a store must have, in the order their problems are listed.
const STORE_FUNCTIONS: readonly string[] = /*#__PURE__*/ freeze(['get', 'set', 'compareAndSet'])

/**
 * Lists what is wrong with the three lifetimes, each as it will be used: given, or its default.
 * A lifetime that is refused counts as its widest value when the next one is compared with it, so one mistake is one line.
 *
 * @param idleMs - How long a session lives without a rotation, given or defaulted.
 * @param absoluteMs - How long a session lives at most, given or defaulted.
 * @param rotateAfterMs - The age at which a cookie is due.
 * @returns One line per lifetime outside its bounds: the idle one from a minute to the absolute one, the absolute one from a minute to thirty days, the rotation age from a second to below the idle one.
 */
function lifetimeProblems(idleMs: unknown, absoluteMs: unknown, rotateAfterMs: unknown): string[] {
  const longest = isIntegerBetween(absoluteMs, SHORTEST_LIFETIME, LONGEST_ABSOLUTE) ? absoluteMs : LONGEST_ABSOLUTE
  const idle = isIntegerBetween(idleMs, SHORTEST_LIFETIME, longest) ? idleMs : longest
  return [
    ...(idle === idleMs ? [] : [`"idleMs" (one hour when omitted) must be an integer between ${SHORTEST_LIFETIME} and "absoluteMs".`]),
    ...integerProblems('absoluteMs', absoluteMs, SHORTEST_LIFETIME, LONGEST_ABSOLUTE),
    ...(isIntegerBetween(rotateAfterMs, SHORTEST_ROTATE_AFTER, idle - 1)
      ? []
      : [`"rotateAfterMs" must be an integer between ${SHORTEST_ROTATE_AFTER} and one below "idleMs".`]),
  ]
}

/**
 * Lists what is wrong with a store that was given.
 *
 * @param store - What the `store` option was given as.
 * @returns One line per function the value lacks.
 */
function storeProblems(store: unknown): string[] {
  const given = (typeof store === 'object' && store !== null ? store : {}) as Record<string, unknown>
  return STORE_FUNCTIONS.filter((name) => typeof given[name] !== 'function').map((name) => `"store.${name}" must be a function.`)
}

/**
 * Lists what is wrong with the options of cookie sessions, in the order their documentation states them.
 *
 * @param given - The options as given, already known to be an object.
 * @param clock - The clock sessions will read.
 * @returns One line per problem: the ring, the name, the protection, `sameSite`, the three lifetimes, `insecure`, the store, its prefix, the clock.
 */
function sessionsProblems(given: Readonly<Record<string, unknown>>, clock: ServiceClock): string[] {
  const { keys, name, protection, sameSite, insecure, store, storePrefix } = given
  const { idleMs = DEFAULT_IDLE, absoluteMs = DEFAULT_ABSOLUTE, rotateAfterMs = DEFAULT_ROTATE_AFTER } = given
  return [
    ...keyRingProblems('keys', keys),
    ...(name === undefined || isName(name)
      ? []
      : ['"name" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.']),
    ...(protection === undefined || protection === 'encrypted' || protection === 'signed'
      ? []
      : ['"protection" must be "encrypted" or "signed".']),
    ...(sameSite === undefined || sameSite === 'lax' || sameSite === 'strict' ? [] : ['"sameSite" must be "lax" or "strict".']),
    ...lifetimeProblems(idleMs, absoluteMs, rotateAfterMs),
    ...(insecure === undefined || typeof insecure === 'boolean' ? [] : ['"insecure" must be a boolean.']),
    ...(store === undefined ? [] : storeProblems(store)),
    ...(storePrefix === undefined || isName(storePrefix)
      ? []
      : ['"storePrefix" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.']),
    ...clockProblems(clock),
  ]
}

/**
 * Checks the options of cookie sessions and fills in every default: the cookie is named `session`, encrypted and `SameSite=Lax`;
 * a session lives an hour without a rotation and twelve hours at most, and its cookie is due for rotation after five minutes.
 * The lifetimes are judged as they will be used, so a default counts: an absolute lifetime below an hour needs an idle lifetime written out beside it.
 * The clock is read once, and one whose reading is not Unix time in milliseconds is refused, since a session's times cross processes and restarts.
 *
 * @param options - The options as a service wrote them.
 * @param clock - The clock sessions will read.
 * @returns The frozen settings, the cookie's full name among them.
 * @throws {TypeError} `Invalid createSessions options:` and one line per problem, in the order the options are documented, then one per member that is no option.
 *
 * @example Reading the defaults
 * ```typescript
 * const settings = resolveSessionsOptions({ keys }, clock)
 * settings.shape // { name: '__Host-session', sameSite: 'lax', insecure: false }
 * settings.idleMs // 3600000
 * ```
 *
 * @example Refusing an idle lifetime longer than the absolute one
 * ```typescript
 * resolveSessionsOptions({ keys, absoluteMs: 1800000 }, clock)
 * // throws TypeError: Invalid createSessions options:
 * //   - "idleMs" (one hour when omitted) must be an integer between 60000 and "absoluteMs".
 * ```
 */
export function resolveSessionsOptions(options: SessionsOptions, clock: ServiceClock): SessionSettings {
  checkOptions('createSessions', options, OPTIONS, (given) => sessionsProblems(given, clock))
  const insecure = options.insecure ?? false
  return freeze({
    keys: options.keys,
    shape: freeze({ name: cookieName(options.name ?? 'session', insecure), sameSite: options.sameSite ?? 'lax', insecure }),
    protection: options.protection ?? 'encrypted',
    idleMs: options.idleMs ?? DEFAULT_IDLE,
    absoluteMs: options.absoluteMs ?? DEFAULT_ABSOLUTE,
    rotateAfterMs: options.rotateAfterMs ?? DEFAULT_ROTATE_AFTER,
    store: options.store ?? null,
    storePrefix: options.storePrefix ?? 'identity',
  })
}
