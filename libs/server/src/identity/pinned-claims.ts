import type { MappedClaims } from './token-verifier'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isFinite, isSafeInteger, MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isPlainObject } from '../service/headers'
import { checkOptions, integerProblems, unknownOptionProblems } from '../service/option-checks'
import { isToken, readRoles, readScopes } from './principal'

/** One claim a token must carry, and the whole text it must have. */
export interface ClaimPin {
  /** The claim's name: 1 to 255 visible ASCII characters. */
  readonly claim: string
  /**
   * The text the claim must equal, character for character and in the same case: 1 to 1024 characters, with no wildcard. An id the issuer writes as a number is pinned as its digits.
   * A claim that is a boolean, a list, an object or null equals no text, so a grant that pins one admits nobody. Leaving the pin out is not the repair, since the grant then admits
   * more than was meant: pin a claim that says the same as text, or check it in a rule of the service's own.
   */
  readonly value: string
}

/** Who a token's caller is when every pin holds. The caller is what the grant says: nothing of the token reaches it. */
export interface ClaimGrant extends MappedClaims {
  /**
   * The claims that must all hold, 1 to 64 of them. A claim pinned twice must equal both texts.
   * An issuer that serves many customers signs a token for each of them, so one pin is the id that customer cannot choose, such as the immutable id of a repository.
   * A ref says which branch a job ran for and not which pipeline definition it ran, so a grant that gives a role to one job pins the definition as well.
   */
  readonly claims: readonly ClaimPin[]
}

/** What a pinned claim mapper is built from. */
export interface PinnedClaimMapperOptions {
  /**
   * The longest a token may live, from its `iat` to its `exp`, in milliseconds, although the token writes both in seconds: at least 1000. Required, and a token without an `iat` maps to nobody.
   * A host whose tokens live an hour needs 3600000. A token that lives longer is refused as `token-unmapped`, the same code as a token no grant matches.
   */
  readonly maxLifetimeMs: number
  /** The grants, tried in order: the first whose every pin holds decides, and no other adds to it. An empty list admits nobody. */
  readonly grants: readonly ClaimGrant[]
}

/** Answers who the caller of verified claims is, or `null` for nobody. It takes the place of a {@link ClaimMapper}, and answers at once, so a service can add rules of its own to what it says. */
export type PinnedClaimMapper = (claims: Readonly<Record<string, unknown>>) => MappedClaims | null

/** One grant as the mapper holds it. */
interface HeldGrant {
  /** The pins, copied. */
  readonly pins: readonly ClaimPin[]
  /** What the grant answers, frozen. */
  readonly caller: MappedClaims
}

// note: The names of the options, of the members of one grant and of one pin, which are all each object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['maxLifetimeMs', 'grants'])
const GRANT_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['claims', 'subject', 'tenant', 'roles', 'scopes'])
const PIN_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['claim', 'value'])

// note: The longest claim read as text, which is also the longest text a pin may have; a longer claim equals nothing.
const LONGEST_CLAIM = 1024

// note: The bounds of the options.
const SHORTEST_LIFETIME = 1000
const MOST_PINS = 64
const LONGEST_CLAIM_NAME = 255
const LONGEST_SUBJECT = 255
const LONGEST_TENANT = 128

// note: A token writes its times in seconds.
const MS_PER_SECOND = 1000

/**
 * Reads a claim as the text a pin is compared with: a text as it is, a whole number as its digits, since an issuer may write an id as either.
 * Nothing is trimmed, folded or normalised. A number too large to be held exactly is not read, since two ids would read as one.
 *
 * @param value - The claim as the token's JSON gave it.
 * @returns The text, or `null` for a claim that is missing, empty, over 1024 characters or of another type.
 *
 * @example Reading an id an issuer writes as a number
 * ```typescript
 * import { claimText } from '@hyperfrontend/server/identity'
 *
 * claimText(1137650466) // => '1137650466'
 * claimText('refs/heads/main') // => 'refs/heads/main'
 * claimText(['refs/heads/main']) // => null
 * ```
 */
export function claimText(value: unknown): string | null {
  const text = isSafeInteger(value) ? `${value as number}` : value
  return typeof text === 'string' && text.length >= 1 && text.length <= LONGEST_CLAIM ? text : null
}

/**
 * Lists what is wrong with one pin.
 *
 * @param pin - The pin as given.
 * @param at - The path of the pin in the options.
 * @returns One line per problem: the claim's name, the text, a member that is none of the two.
 */
function pinProblems(pin: unknown, at: string): string[] {
  if (!isPlainObject(pin)) {
    return [`"${at}" must be an object.`]
  }
  const { claim, value } = pin
  return [
    ...(isToken(claim, LONGEST_CLAIM_NAME) ? [] : [`"${at}.claim" must be 1 to ${LONGEST_CLAIM_NAME} visible ASCII characters.`]),
    ...(typeof value === 'string' && claimText(value) !== null
      ? []
      : [`"${at}.value" must be a string of 1 to ${LONGEST_CLAIM} characters.`]),
    ...unknownOptionProblems(pin, PIN_MEMBERS, at),
  ]
}

/**
 * Lists what is wrong with one grant.
 *
 * @param grant - The grant as given.
 * @param at - The path of the grant in the options.
 * @returns One line per problem: the pins, the subject, the tenant, the roles, the scopes, a member that is none of the five.
 */
function grantProblems(grant: unknown, at: string): string[] {
  if (!isPlainObject(grant)) {
    return [`"${at}" must be an object.`]
  }
  const { claims, subject, tenant, roles, scopes } = grant
  // how: spreading turns a hole into `undefined`, which is no pin, where a plain walk would skip it
  const pins: readonly unknown[] = isArray(claims) ? [...claims] : []
  return [
    // why: a grant without a pin would hold for every token of the issuer
    ...(pins.length >= 1 && pins.length <= MOST_PINS
      ? pins.flatMap((pin, index) => pinProblems(pin, `${at}.claims[${index}]`))
      : [`"${at}.claims" must be an array of 1 to ${MOST_PINS} pins.`]),
    ...(isToken(subject, LONGEST_SUBJECT) ? [] : [`"${at}.subject" must be 1 to ${LONGEST_SUBJECT} visible ASCII characters.`]),
    ...(isToken(tenant, LONGEST_TENANT) ? [] : [`"${at}.tenant" must be 1 to ${LONGEST_TENANT} visible ASCII characters.`]),
    ...(readRoles(roles) === undefined
      ? [`"${at}.roles" must be an array of at most 64 roles, each 1 to 64 visible ASCII characters.`]
      : []),
    ...(readScopes(scopes) === undefined
      ? [`"${at}.scopes" must be null or an array of at most 64 scopes, each 1 to 128 visible ASCII characters.`]
      : []),
    ...unknownOptionProblems(grant, GRANT_MEMBERS, at),
  ]
}

/**
 * Lists what is wrong with the options of a mapper, in the order its documentation states them.
 *
 * @param given - The options as given, already known to be an object.
 * @returns One line per problem.
 */
function mapperProblems(given: Readonly<Record<string, unknown>>): string[] {
  const { maxLifetimeMs, grants } = given
  return [
    ...integerProblems('maxLifetimeMs', maxLifetimeMs, SHORTEST_LIFETIME, MAX_SAFE_INTEGER),
    // how: spreading turns a hole into `undefined`, which is no grant, where a plain walk would skip it
    ...(isArray(grants)
      ? [...grants].flatMap((grant, index) => grantProblems(grant, `grants[${index}]`))
      : ['"grants" must be an array of grants.']),
  ]
}

/**
 * Copies a grant, so nothing a caller does to its options later changes who is admitted.
 *
 * @param grant - The grant, already checked.
 * @returns The pins and the caller, frozen.
 */
function holdGrant(grant: ClaimGrant): HeldGrant {
  const { claims, subject, tenant, roles, scopes } = grant
  return {
    pins: claims.map(({ claim, value }) => ({ claim, value })),
    caller: freeze({ subject, tenant, roles: freeze([...roles]), scopes: scopes === null ? null : freeze([...scopes]) }),
  }
}

/**
 * Builds the claim mapping of an issuer whose callers are known by exact claims, such as the workload tokens of a CI host: each grant pins claims to whole texts,
 * and a token whose claims equal every pin of a grant is the caller that grant names. It runs after the verifier has judged the signature, the times and the audience, and judges none of them again but the token's lifetime.
 * A token without an `iat`, one that lives longer than `maxLifetimeMs`, and one that no grant matches map to nobody, and a verifier refuses all three as `token-unmapped`:
 * when a token with the right claims is refused, compare its lifetime with `maxLifetimeMs` first.
 *
 * @param options - The longest lifetime and the grants.
 * @returns The mapping, for the `mapClaims` of a token issuer.
 * @throws {TypeError} `Invalid pinnedClaimMapper options:` and one line per problem, a member that is no option among them, in a grant and in a pin as well. No line holds a value.
 *
 * @example Admitting the release workflow of one repository, and no other workflow on its main branch
 * ```typescript
 * import { createTokenVerifier, pinnedClaimMapper } from '@hyperfrontend/server/identity'
 *
 * const verifier = createTokenVerifier({
 *   issuers: [
 *     {
 *       issuer: 'https://ci.example',
 *       audience: 'releases',
 *       jwksUri: 'https://ci.example/keys',
 *       mapClaims: pinnedClaimMapper({
 *         maxLifetimeMs: 600000,
 *         grants: [
 *           {
 *             claims: [
 *               { claim: 'repository_id', value: '1137650466' },
 *               { claim: 'ref', value: 'refs/heads/main' },
 *               { claim: 'workflow_ref', value: 'acme/app/.github/workflows/release.yml@refs/heads/main' },
 *             ],
 *             subject: 'ci:1137650466:release',
 *             tenant: 'acme',
 *             roles: ['publisher'],
 *             scopes: [],
 *           },
 *         ],
 *       }),
 *     },
 *   ],
 * })
 * ```
 *
 * @example Adding a rule of the service's own to a grant
 * ```typescript
 * import { claimText, pinnedClaimMapper } from '@hyperfrontend/server/identity'
 *
 * const callerOf = pinnedClaimMapper({ maxLifetimeMs: 600000, grants })
 * const mapClaims = (claims) => {
 *   const caller = callerOf(claims)
 *   const run = claimText(claims['run_id'])
 *   return caller === null || run === null ? null : { ...caller, scopes: [`run:${run}`] }
 * }
 * ```
 */
export function pinnedClaimMapper(options: PinnedClaimMapperOptions): PinnedClaimMapper {
  checkOptions('pinnedClaimMapper', options, OPTIONS, mapperProblems)
  const { maxLifetimeMs } = options
  const grants = options.grants.map(holdGrant)
  return (claims) => {
    const { iat, exp } = claims
    if (!isFinite(iat) || !isFinite(exp) || ((exp as number) - (iat as number)) * MS_PER_SECOND > maxLifetimeMs) {
      return null
    }
    return grants.find(({ pins }) => pins.every(({ claim, value }) => claimText(claims[claim]) === value))?.caller ?? null
  }
}
