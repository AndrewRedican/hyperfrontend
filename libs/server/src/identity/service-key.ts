import type { Secret } from '../environment/readers'
import type { ServiceRequest } from '../service/contract'
import type { Authenticator, Principal, Reading } from './types'
import { freeze, keys as namesOf } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isPlainObject } from '../service/headers'
import { checkOptions, unknownOptionProblems } from '../service/option-checks'
import { digestEquals, sha256 } from './crypto'
import { isToken, readRoles, readScopes } from './principal'

/** One service key and who presenting it makes the caller. */
export interface ServiceKeyEntry {
  /** The key, read from the environment with `asSecret({ minLength: 32 })`: 32 to 512 visible ASCII characters. */
  readonly secret: Secret
  /** The tenant the key's caller acts in. */
  readonly tenant: string
  /** The roles the key's caller has. */
  readonly roles: readonly string[]
  /** What the key is narrowed to. `null` narrows nothing; it is written out. */
  readonly scopes: readonly string[] | null
}

/** What the service-key authenticator is built from. */
export interface ServiceKeyOptions {
  /** The keys by name, 1 to 32 of them. A name is the principal's subject and the credential's id: `[a-z0-9][a-z0-9-]{0,31}`. */
  readonly keys: Readonly<Record<string, ServiceKeyEntry>>
  /** Names this service's set of keys in the issuer, `urn:service-keys:<realm>`: `[a-z0-9][a-z0-9-]{0,31}`. Required, and different for every service. */
  readonly realm: string
}

/** One configured key as it was read at construction: everything but the secret, of which only the digest is left. */
interface KeyDraft {
  /** The key's name. */
  readonly name: string
  /** The SHA-256 digest of the secret, or `null` for a secret that was refused. */
  readonly digest: Buffer | null
  /** The tenant as given. */
  readonly tenant: unknown
  /** A frozen copy of the roles, or `undefined` for roles that were refused. */
  readonly roles: readonly string[] | undefined
  /** `null`, a frozen copy of the scopes, or `undefined` for scopes that were refused or left out. */
  readonly scopes: readonly string[] | null | undefined
}

/** What the options were read into: what is wrong with them, and the keys as far as they could be read. */
interface OptionsReading {
  /** One line per problem, in the stated order. */
  readonly problems: readonly string[]
  /** One draft per key whose name fits the grammar. */
  readonly drafts: readonly KeyDraft[]
}

/** One key as the authenticator holds it. */
interface HeldKey {
  /** The SHA-256 digest of the secret. The secret itself is not kept. */
  readonly digest: Buffer
  /** What presenting the key answers. */
  readonly reading: Reading
}

// note: The name of a key and of a realm: what becomes a subject, a credential id and the last part of an issuer.
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

// note: The names of the options and of the members of one key, which are all each object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['keys', 'realm'])
const KEY_MEMBERS: readonly string[] = /*#__PURE__*/ freeze(['secret', 'tenant', 'roles', 'scopes'])

// note: The bounds of the options and of what a request may present.
const MOST_KEYS = 32
const SHORTEST_SECRET = 32
const LONGEST_SECRET = 512
const LONGEST_TENANT = 128

// note: The one refusal of this authenticator: a value that is no key, and a key nobody configured, are told apart by nothing.
const UNKNOWN: Reading = /*#__PURE__*/ freeze({ outcome: 'refused', status: 401, code: 'key-unknown' })

/**
 * Reveals a configured secret once and keeps only its digest.
 *
 * @param secret - What an entry was given as its secret.
 * @returns The SHA-256 digest of the text, or `null` for a value that reveals nothing, or reveals something other than 32 to 512 visible ASCII characters.
 */
function digestOf(secret: unknown): Buffer | null {
  try {
    const text: unknown = (secret as Secret).reveal()
    return isToken(text, LONGEST_SECRET) && text.length >= SHORTEST_SECRET ? sha256(text) : null
  } catch {
    // why: a value that is no secret reveals nothing, and its error is not the caller's to read
    return null
  }
}

/**
 * Reads an entry of `keys` as a record of members.
 *
 * @param entry - The entry as given.
 * @returns The entry when it is a plain object, else an empty record, so that every member reads as refused and none as unknown.
 */
function membersOf(entry: unknown): Record<string, unknown> {
  return isPlainObject(entry) ? entry : {}
}

/**
 * Reads one named entry of `keys`.
 *
 * @param name - The entry's name, already known to fit the grammar.
 * @param entry - The entry as given.
 * @returns The draft; an entry that is no object reads as one with every member refused.
 */
function draftOf(name: string, entry: unknown): KeyDraft {
  const { secret, tenant, roles, scopes } = membersOf(entry)
  return { name, digest: digestOf(secret), tenant, roles: readRoles(roles), scopes: readScopes(scopes) }
}

/**
 * Lists what is wrong with one key. A line names the key and never anything of its secret.
 *
 * @param draft - The key as read.
 * @param earlier - The keys read before it.
 * @returns One line per problem: the secret, the tenant, the roles, the scopes, a secret another key already has.
 */
function draftProblems(draft: KeyDraft, earlier: readonly KeyDraft[]): string[] {
  const at = `keys.${draft.name}`
  const { digest } = draft
  const shared = digest !== null && earlier.some((other) => other.digest !== null && other.digest.equals(digest))
  return [
    ...(digest === null ? [`"${at}.secret" must be a secret of ${SHORTEST_SECRET} to ${LONGEST_SECRET} visible ASCII characters.`] : []),
    ...(isToken(draft.tenant, LONGEST_TENANT) ? [] : [`"${at}.tenant" must be 1 to ${LONGEST_TENANT} visible ASCII characters.`]),
    ...(draft.roles === undefined ? [`"${at}.roles" must be an array of at most 64 roles, each 1 to 64 visible ASCII characters.`] : []),
    ...(draft.scopes === undefined
      ? [`"${at}.scopes" must be null or an array of at most 64 scopes, each 1 to 128 visible ASCII characters.`]
      : []),
    ...(shared ? [`"${at}.secret" must not be the secret of another key.`] : []),
  ]
}

/**
 * Reads the options: what is wrong with them, in the order the documentation states, and the keys with each secret revealed once.
 * A member of a key that is none of its four is a problem of that key, listed after its others.
 * A name outside the grammar is never quoted, since it is a value that was given and could be a secret written in the wrong place.
 *
 * @param given - The options as given, already known to be an object.
 * @returns The problems and the drafts.
 */
function readOptions(given: Readonly<Record<string, unknown>>): OptionsReading {
  const { keys, realm } = given
  const names = isPlainObject(keys) ? namesOf(keys) : []
  const counted = names.length >= 1 && names.length <= MOST_KEYS
  const drafts = counted
    ? names.filter((name) => NAME.test(name)).map((name) => draftOf(name, (keys as Record<string, unknown>)[name]))
    : []
  return {
    problems: [
      ...(counted ? [] : [`"keys" must be an object of 1 to ${MOST_KEYS} named keys.`]),
      ...(drafts.length === names.length || !counted
        ? []
        : ['"keys" must name each key with 1 to 32 characters of a-z, 0-9 and "-", the first a letter or a digit.']),
      ...drafts.flatMap((draft, index) => [
        ...draftProblems(draft, drafts.slice(0, index)),
        ...unknownOptionProblems(membersOf((keys as Record<string, unknown>)[draft.name]), KEY_MEMBERS, `keys.${draft.name}`),
      ]),
      ...(typeof realm === 'string' && NAME.test(realm)
        ? []
        : ['"realm" must be 1 to 32 characters of a-z, 0-9 and "-", the first a letter or a digit.']),
    ],
    drafts,
  }
}

/**
 * Builds what the authenticator holds of one key: its digest and the reading it answers with.
 *
 * @param draft - The key as read, every member of it accepted.
 * @param realm - The realm the keys belong to.
 * @returns The digest and the frozen reading, whose principal is the key's caller.
 */
function heldKey(draft: KeyDraft, realm: string): HeldKey {
  const principal: Principal = freeze({
    issuer: `urn:service-keys:${realm}`,
    subject: draft.name,
    tenant: draft.tenant as string,
    roles: draft.roles as readonly string[],
    credential: freeze({ kind: 'key', id: draft.name, scopes: draft.scopes as readonly string[] | null, via: null }),
  })
  return { digest: draft.digest as Buffer, reading: freeze({ outcome: 'identified', principal }) }
}

/**
 * Builds the authenticator for a key shared with one service, presented in the `X-Api-Key` header. It is explicit and its name is `key`.
 * It claims every request that has the header, whatever it holds, and reads nothing else: not `Authorization`, not a query parameter.
 * Each secret is revealed once, when the authenticator is built, and only its SHA-256 digest is kept. A presented value is digested and compared in constant time
 * against the digest of every configured key, with no early exit, so the time a refusal takes says nothing about which key came close.
 * A match makes the caller `urn:service-keys:<realm>` with the key's name as subject and as credential id; anything else is refused 401 `key-unknown`.
 *
 * @param options - The keys by name, and the realm that names this service's set of keys.
 * @returns The frozen authenticator.
 * @throws {TypeError} `Invalid serviceKey options:` and one line per problem, a member that is no option among them, in a key as well. A line names a key and never holds anything of a secret.
 *
 * @example Letting a deploy pipeline in with a key from the environment
 * ```typescript
 * import { asSecret, defineEnvironment, required } from '@hyperfrontend/server/environment'
 * import { serviceKey } from '@hyperfrontend/server/identity'
 *
 * const environment = defineEnvironment({ keys: { CI_KEY: required(asSecret({ minLength: 32 })) } })
 * const { CI_KEY } = environment.load(process.env).keys
 * const pipeline = serviceKey({ realm: 'reports', keys: { ci: { secret: CI_KEY, tenant: 'acme', roles: ['deployer'], scopes: null } } })
 * // a request with the right X-Api-Key is the caller 'urn:service-keys:reports ci', with a credential of kind 'key' and id 'ci'
 * ```
 */
export function serviceKey(options: ServiceKeyOptions): Authenticator {
  let drafts: readonly KeyDraft[] = []
  checkOptions('serviceKey', options, OPTIONS, (given) => {
    const reading = readOptions(given)
    drafts = reading.drafts
    return reading.problems
  })
  const held = drafts.map((draft) => heldKey(draft, options.realm))
  return freeze({
    name: 'key',
    ambient: false,
    authorization: false,
    claims: (request: ServiceRequest) => request.headers['x-api-key'] !== undefined,
    read: (request: ServiceRequest): Reading => {
      const presented = request.headers['x-api-key']
      if (!isToken(presented, LONGEST_SECRET)) {
        return UNKNOWN
      }
      const digest = sha256(presented)
      // why: every key is compared before any result is looked at, so a match costs the same time as a miss
      const matched = held.map((key) => digestEquals(digest, key.digest)).indexOf(true)
      return matched === -1 ? UNKNOWN : (held[matched] as HeldKey).reading
    },
  })
}
