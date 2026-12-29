import type { BaseContext, NoContext, ServiceRequest, ServiceResponse, Step } from '../service/contract'
import type { Authenticator, Identified, IdentityOptions, IdentityStep, MaybeIdentified, Principal } from './types'
import { validateHeaderValue } from 'node:http'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { httpError, isFailureCode, renderFailure } from '../service/http-error'
import { refuseOptions, unknownOptionProblems } from '../service/option-checks'
import { readAuthorization } from './authorization-header'
import { isName } from './options'
import { checkPrincipal } from './principal'
import { challengeHeaders, createRefuse } from './refuse'
import { withPrivateDefault, withStepCookies } from './step-cookies'

/** One authenticator as a step holds it: what it declared when the step was built, each member read once, and the object its two functions are called on. */
interface Listed {
  /** What the request's event shows under `auth`. */
  readonly name: unknown
  /** Whether a browser attaches the credential by itself. */
  readonly ambient: unknown
  /** Whether the credential arrives in the `Authorization` header. */
  readonly authorization: unknown
  /** What the entry held under `claims` when the step was built. */
  readonly claims: unknown
  /** What the entry held under `read` when the step was built. */
  readonly read: unknown
  /** The authenticator itself. */
  readonly source: Authenticator
}

/** What a step was built with, checked. */
interface StepSetup {
  /** The authenticators, in listed order. */
  readonly listed: readonly Listed[]
  /** The `WWW-Authenticate` value of a 401, or `null` for none. */
  readonly challenge: string | null
  /** The `Authorization` schemes treated as absent, in lower case. */
  readonly ignored: readonly string[]
  /** Whether a request with no credential is refused. */
  readonly required: boolean
}

/** A reading whose members were each read once and found to be of a shape the step accepts. */
interface SoundReading {
  /** Which of the three shapes it is. */
  readonly outcome: unknown
  /** What an identified reading holds as the caller, not yet checked. */
  readonly principal: unknown
  /** The status of a refused reading. */
  readonly status: unknown
  /** The failure code of a refused reading. */
  readonly code: unknown
  /** The `Set-Cookie` lines the reading carries; none when it had no such member. */
  readonly cookies: readonly string[]
}

/** What a step decided about one request. */
interface Decision {
  /** The status of the refusal to answer with, or `null` when the rest of the pipeline runs. */
  readonly status: number | null
  /** The failure code of the refusal; empty when there is none. */
  readonly code: string
  /** The caller, or `null` for nobody. */
  readonly principal: Principal | null
  /** The `Set-Cookie` lines collected from the readings, in the order they were read. */
  readonly cookies: readonly string[]
}

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['challenge', 'ignoreSchemes'])

// note: An `Authorization` scheme a step can be told to treat as absent.
const SCHEME = /^[A-Za-z][A-Za-z0-9-]{0,31}$/

// note: The most authenticators a step holds, the most schemes it ignores and the most characters of its challenge.
const MOST_AUTHENTICATORS = 8
const MOST_SCHEMES = 8
const LONGEST_CHALLENGE = 256

/**
 * Tells whether a value can be the challenge of a step.
 *
 * @param value - What the `challenge` option was given as.
 * @returns `true` for `null` and for 1 to 256 characters Node sends as a header value.
 */
function isChallenge(value: unknown): value is string | null {
  if (value === null) {
    return true
  }
  if (typeof value !== 'string' || value.length < 1 || value.length > LONGEST_CHALLENGE) {
    return false
  }
  try {
    validateHeaderValue('WWW-Authenticate', value)
    return true
  } catch {
    // why: the validator's error quotes the value, and all that matters here is that it cannot be sent
    return false
  }
}

/**
 * Reads the list of authenticators, each member of each entry once.
 *
 * @param authenticators - What was handed in as the list.
 * @returns The entries in listed order, or `null` for a value that is no array of 1 to 8 entries.
 */
function listedFrom(authenticators: unknown): Listed[] | null {
  if (!isArray(authenticators) || authenticators.length < 1 || authenticators.length > MOST_AUTHENTICATORS) {
    return null
  }
  // how: spreading turns a hole into `undefined`, which is read as an entry with no member, where a plain walk would skip it
  return [...authenticators].map((entry: unknown) => {
    const given = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    const { name, ambient, authorization, claims, read } = given
    return { name, ambient, authorization, claims, read, source: entry as Authenticator }
  })
}

/**
 * Lists what is wrong with the authenticators of a step.
 *
 * @param listed - The entries as read, or `null` when the list itself was refused.
 * @returns One line for a refused list, else one line per member of an entry that is not what it must be, then one line when two entries share a name.
 */
function listedProblems(listed: readonly Listed[] | null): string[] {
  if (listed === null) {
    return [`"authenticators" must be an array of 1 to ${MOST_AUTHENTICATORS} authenticators.`]
  }
  const names = listed.map((entry) => entry.name).filter(isName)
  return [
    ...listed.flatMap((entry, index) => [
      ...(isName(entry.name)
        ? []
        : [`"authenticators[${index}].name" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.`]),
      ...(typeof entry.ambient === 'boolean' ? [] : [`"authenticators[${index}].ambient" must be a boolean.`]),
      ...(typeof entry.authorization === 'boolean' ? [] : [`"authenticators[${index}].authorization" must be a boolean.`]),
      ...(typeof entry.claims === 'function' ? [] : [`"authenticators[${index}].claims" must be a function.`]),
      ...(typeof entry.read === 'function' ? [] : [`"authenticators[${index}].read" must be a function.`]),
    ]),
    ...(createSet(names).size === names.length ? [] : ['"authenticators" must not hold two authenticators of one name.']),
  ]
}

/**
 * Lists what is wrong with the options of a step.
 *
 * @param options - What was handed in as the options.
 * @returns The single line for a value that is no object, else one line each for a refused challenge and a refused list of schemes, then one per member that is no option.
 */
function optionProblems(options: unknown): string[] {
  if (typeof options !== 'object' || options === null || isArray(options)) {
    return ['"options" must be an object.']
  }
  const { challenge, ignoreSchemes } = options as Record<string, unknown>
  const schemes: readonly unknown[] | null = isArray(ignoreSchemes) && ignoreSchemes.length <= MOST_SCHEMES ? [...ignoreSchemes] : null
  return [
    ...(isChallenge(challenge) ? [] : ['"challenge" must be null or 1 to 256 characters that make a valid header value.']),
    ...(ignoreSchemes === undefined || (schemes !== null && schemes.every((scheme) => typeof scheme === 'string' && SCHEME.test(scheme)))
      ? []
      : [
          `"ignoreSchemes" must be an array of at most ${MOST_SCHEMES} schemes, each a letter, then at most 31 letters, digits or hyphens.`,
        ]),
    ...unknownOptionProblems(options as Record<string, unknown>, OPTIONS),
  ]
}

/**
 * Reports a fault of an authenticator and ends the request with the 500 that names it. A reading or a principal that fails its check is never a caller.
 *
 * @param context - The context the fault is reported through.
 * @param code - `authenticator-invalid` or `principal-invalid`.
 * @throws {HttpError} 500 with the code, always.
 */
function fault(context: BaseContext, code: string): never {
  context.report(code, createTypeError('identity: an authenticator returned a reading or a principal that failed its check'))
  throw httpError(500, code)
}

/**
 * Reads what an authenticator returned, each member once, and tells whether it is one of the three readings.
 *
 * @param value - What `read` resolved with, which no compiler need have seen.
 * @returns The members, or `null` for a value of no known outcome, a refusal whose status is not 401 or 403 or whose code is no failure code, cookies that are no array of non-empty strings, and a value that throws while it is read.
 */
function soundReading(value: unknown): SoundReading | null {
  try {
    const { outcome, principal, status, code, cookies } = value as Record<string, unknown>
    // how: spreading reads each line once and turns a hole into `undefined`, which is no line
    const lines: readonly unknown[] = cookies === undefined ? [] : [...(isArray(cookies) ? cookies : [undefined])]
    const shaped =
      outcome === 'identified' ||
      outcome === 'absent' ||
      (outcome === 'refused' && (status === 401 || status === 403) && isFailureCode(code))
    return shaped && lines.every((line) => typeof line === 'string' && line !== '')
      ? { outcome, principal, status, code, cookies: lines as string[] }
      : null
  } catch {
    // why: a reading that throws while it is read is no reading, and its error could quote what it holds
    return null
  }
}

/**
 * Reads the authenticators whose turn it is, one after the other, until one of them knows the caller or turns the request away.
 * An ambient authenticator that answers `absent` passes the turn on and its cookies are kept; an explicit one may not answer so.
 * A caller is checked and frozen before anything else sees it, and one from an ambient authenticator must hold a session credential.
 *
 * @param turn - The authenticators still to read: the one explicit authenticator that claimed, or every ambient one that did, in listed order.
 * @param request - The request being decided.
 * @param context - The request's context.
 * @param cookies - The lines collected from the readings so far.
 * @returns The refusal of a reading, the caller, or nobody, with every line collected.
 */
async function readInTurn(
  turn: readonly Listed[],
  request: ServiceRequest,
  context: BaseContext,
  cookies: readonly string[]
): Promise<Decision> {
  const [entry, ...rest] = turn
  if (entry === undefined) {
    return { status: null, code: '', principal: null, cookies }
  }
  const reading = soundReading(await entry.source.read(request, context))
  if (reading === null || (reading.outcome === 'absent' && entry.ambient !== true)) {
    return fault(context, 'authenticator-invalid')
  }
  const collected = [...cookies, ...reading.cookies]
  if (reading.outcome === 'absent') {
    return readInTurn(rest, request, context, collected)
  }
  if (reading.outcome === 'refused') {
    return { status: reading.status as number, code: reading.code as string, principal: null, cookies: collected }
  }
  const principal = checkPrincipal(reading.principal)
  if (principal === null) {
    return fault(context, 'principal-invalid')
  }
  if (entry.ambient === true && principal.credential.kind !== 'session') {
    return fault(context, 'authenticator-invalid')
  }
  context.annotate('auth', entry.name as string)
  return { status: null, code: '', principal, cookies: collected }
}

/**
 * Decides who is calling. Every authenticator is asked once, in listed order, whether the request carries its credential.
 * An `Authorization` header that no authenticator reading that header claimed, and whose scheme is not ignored, is a wrong credential whatever else the request carries.
 * Two explicit credentials are refused, so listing order never decides who the caller is. One explicit credential decides alone; without one the ambient ones are read in listed order.
 *
 * @param setup - What the step was built with.
 * @param request - The request being decided.
 * @param context - The request's context.
 * @returns The refusal to answer with, the caller, or nobody.
 */
function decide(setup: StepSetup, request: ServiceRequest, context: BaseContext): Decision | Promise<Decision> {
  // why: only exactly `true` counts, so an authenticator that returns something truthy by mistake claims nothing
  const claimed = setup.listed.filter((entry) => entry.source.claims(request) === true)
  const header = readAuthorization(request.headers.authorization)
  if (header !== null && !setup.ignored.includes(header.scheme) && !claimed.some((entry) => entry.authorization === true)) {
    return { status: 401, code: 'credential-unclaimed', principal: null, cookies: [] }
  }
  const explicit = claimed.filter((entry) => entry.ambient !== true)
  if (explicit.length > 1) {
    return { status: 401, code: 'credential-ambiguous', principal: null, cookies: [] }
  }
  return readInTurn(explicit.length === 1 ? explicit : claimed, request, context, [])
}

/**
 * Builds the answer to a refusal the step decided on: the boundary's own rendering of the failure, with the step's challenge on a 401, and the cookies of the readings.
 * The refusal is returned and not thrown, so a cookie can ride on it, and the step writes the `failure` annotation the boundary writes for a thrown one.
 *
 * @param setup - What the step was built with.
 * @param context - The request's context.
 * @param decision - A decision that refuses, or one that found nobody where somebody is required.
 * @returns The response.
 */
function refusalOf(setup: StepSetup, context: BaseContext, decision: Decision): ServiceResponse {
  const status = decision.status ?? 401
  const code = decision.status === null ? 'unauthenticated' : decision.code
  context.annotate('failure', code)
  return withStepCookies(renderFailure(httpError(status, code, status === 401 ? challengeHeaders(setup.challenge) : {})), decision.cookies)
}

/**
 * Builds an identity step of either kind.
 *
 * @param name - The function a caller wrote, which the construction error names.
 * @param authenticators - The authenticators, as given.
 * @param options - The options, as given.
 * @param required - Whether a request with no credential is refused.
 * @returns The frozen step and its refusal.
 */
function identityStep(name: string, authenticators: unknown, options: unknown, required: boolean): IdentityStep<MaybeIdentified> {
  const listed = listedFrom(authenticators)
  refuseOptions(name, [...listedProblems(listed), ...optionProblems(options)])
  const { challenge, ignoreSchemes } = options as IdentityOptions
  const ignored = [...(ignoreSchemes ?? [])].map((scheme) => scheme.toLowerCase())
  const setup: StepSetup = { listed: listed as Listed[], challenge, ignored, required }
  const step: Step<NoContext, MaybeIdentified> = async (request, context, next) => {
    if ('principal' in context) {
      throw httpError(500, 'identity-step-repeated')
    }
    const decision = await decide(setup, request, context)
    if (decision.status !== null || (decision.principal === null && setup.required)) {
      return refusalOf(setup, context, decision)
    }
    const response = withStepCookies(await next({ principal: decision.principal }), decision.cookies)
    return decision.principal === null ? response : withPrivateDefault(response)
  }
  return freeze({ step, refuse: createRefuse(challenge) })
}

/**
 * Builds the step that lets only an identified caller through, and the refusal that belongs to it. Everything inside the step reads the caller as `context.principal`, checked and frozen.
 * An explicit credential (a header) is read before an ambient one (a cookie), whatever the listing order. A credential that reads as refused ends the request: it never falls through to another authenticator.
 * Two explicit credentials on one request are a 401, and so is an `Authorization` header that no authenticator claimed, unless its scheme is listed in `ignoreSchemes`.
 * A request that repeats `Authorization` or `Proxy-Authorization` never reaches a step: the listener answers it 400 `repeated-credential`.
 * A request with no credential is answered 401 `unauthenticated` with the challenge. Refusals are returned, so the cookies of a reading ride on them;
 * a response the step adds a cookie to says exactly `Cache-Control: no-store` and loses every other header that would give it a lifetime in a cache.
 * Any other response to an identified caller that carries no `Cache-Control`, in any spelling, gets `Cache-Control: private`, so a header rule outside the step gives it no lifetime in a shared cache.
 * A response that carries the header keeps it as the handler wrote it, a deliberate `public, max-age=60` included.
 * A second identity step in one pipeline is a 500, and so is a principal that fails its check: it is never a caller.
 *
 * @param authenticators - 1 to 8 authenticators with distinct names.
 * @param options - The challenge of a 401, always written out, and the `Authorization` schemes to treat as absent.
 * @returns The frozen step and its refusal.
 * @throws {TypeError} `Invalid requireIdentity options:` and one line per problem, a member that is no option among them.
 *
 * @example Putting an API behind signed tokens and a pipeline's key
 * ```typescript
 * import { chain, guard, jsonResponse, route } from '@hyperfrontend/server'
 * import { bearerToken, requireIdentity, requireRole, serviceKey } from '@hyperfrontend/server/identity'
 *
 * const callers = requireIdentity([bearerToken(verifier), serviceKey(keys)], { challenge: 'Bearer' })
 * const publishers = chain(callers.step, requireRole('publisher'))
 * const publish = route(
 *   'POST',
 *   '/releases',
 *   guard(publishers, (_request, { principal }) => jsonResponse(201, { by: principal.subject }))
 * )
 * // no credential: 401 with WWW-Authenticate: Bearer; a token and a key at once: 401, logged as credential-ambiguous
 * ```
 */
export function requireIdentity(authenticators: readonly Authenticator[], options: IdentityOptions): IdentityStep<Identified> {
  return identityStep('requireIdentity', authenticators, options, true) as unknown as IdentityStep<Identified>
}

/**
 * Builds the step that identifies a caller when the request carries a credential and lets a request without one through as nobody: `context.principal` is the caller or `null`.
 * Everything else is as `requireIdentity` decides it: a credential that is presented and wrong is still a 401, never a quiet anonymous request.
 * A response to a caller that says nothing about caching gets `Cache-Control: private` here too; a response to nobody is left as the handler wrote it.
 * A handler behind it turns a caller away with the step's own `refuse`, written in return position.
 *
 * @param authenticators - 1 to 8 authenticators with distinct names.
 * @param options - The challenge of a 401, always written out, and the `Authorization` schemes to treat as absent.
 * @returns The frozen step and its refusal.
 * @throws {TypeError} `Invalid optionalIdentity options:` and one line per problem, a member that is no option among them.
 *
 * @example Serving public pages to everybody and drafts to their tenant
 * ```typescript
 * import type { Handler } from '@hyperfrontend/server'
 * import type { MaybeIdentified } from '@hyperfrontend/server/identity'
 * import { guard, jsonResponse, route } from '@hyperfrontend/server'
 * import { optionalIdentity, sessionCookie } from '@hyperfrontend/server/identity'
 *
 * const readers = optionalIdentity([sessionCookie(sessions, { refresh: 'keep' })], { challenge: null })
 * const read: Handler<MaybeIdentified> = (_request, { principal }) => {
 *   const page = findPage()
 *   if (page !== null && page.published) return jsonResponse(200, page)
 *   if (principal === null || page === null || principal.tenant !== page.tenant) return readers.refuse(principal, { hide: true })
 *   return jsonResponse(200, page)
 * }
 * export const pages = route('GET', '/pages/:id', guard(readers.step, read))
 * // a stranger and a caller of another tenant get the same 404 for a draft as for a page that does not exist
 * ```
 */
export function optionalIdentity(authenticators: readonly Authenticator[], options: IdentityOptions): IdentityStep<MaybeIdentified> {
  return identityStep('optionalIdentity', authenticators, options, false)
}
