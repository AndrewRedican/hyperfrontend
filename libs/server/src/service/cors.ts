import type { ServiceResponse, Step } from './contract'
import type { Method } from './router'
import { validateHeaderName } from 'node:http'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { appendVary, setHeader } from './headers'
import { httpError } from './http-error'
import { checkOptions, integerProblems } from './option-checks'
import { isSerialisedOrigin, parseOriginPattern } from './origins'

/** What a browser on another origin may do. A member that is none of these options is refused. */
export interface CorsOptions {
  /**
   * Origins granted. An entry is either an origin, compared exactly as a browser serialises it (`https://site.example`), or an origin pattern:
   * an `http` or `https` origin whose host holds one `*` inside its first label, such as `https://*.site.example` or `https://docs-*-team.host.example`.
   * The `*` stands for one or more letters, digits or hyphens and never a dot, so it never reaches into another label; the scheme, the rest of
   * the host and the port are compared exactly. A bare `*`, a second `*`, or one anywhere else is refused.
   * A pattern grants every host it matches, whoever holds it: on a domain many parties share, such as `*.hosting.example` where anyone may
   * take a name, it grants all of them, and the step cannot tell such a domain from one a single owner holds.
   */
  readonly origins: readonly string[]
  /** Methods a preflight is granted; `GET` and `HEAD` when omitted. A browser preflights `QUERY`, which is not a safelisted method, so list it for a `QUERY` route a page on another origin calls. */
  readonly methods?: readonly Method[]
  /** Request headers a preflight is granted; none when omitted. */
  readonly headers?: readonly string[]
  /** Seconds a browser may cache a preflight; 600 when omitted. */
  readonly maxAgeSeconds?: number
  /** Whether credentialed requests are granted; `false` when omitted. */
  readonly credentials?: boolean
}

/** The options of a cors step, checked and turned into what each answer needs. */
interface CorsPlan {
  /** Tells whether an origin is granted, read from a copy of the origins so that a later change to the options grants nothing. */
  readonly grants: (origin: string) => boolean
  /** Whether credentialed requests are granted. */
  readonly credentials: boolean
  /** The headers a granted preflight carries after the origin, in the order they are sent. */
  readonly preflight: Readonly<Record<string, string>>
}

// note: Every method a preflight may be granted, in the order the refusal of another one lists them.
const METHODS: readonly string[] = /*#__PURE__*/ freeze(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'QUERY', 'OPTIONS'])

// note: The longest a browser is asked to keep a preflight: one day.
const LONGEST_MAX_AGE = 86400

// note: Every option a cors step has.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['origins', 'methods', 'headers', 'maxAgeSeconds', 'credentials'])

// note: What ends the problem line of an entry that holds a `*` the pattern grammar refuses.
const PATTERN_LINE = 'must hold its one "*" inside the first label of an http or https host, such as "https://*.site.example".'

/**
 * Reports whether a value is a name Node would send as a header.
 *
 * @param entry - The value offered as a header name.
 * @returns `true` for a string of token characters.
 */
function isHeaderName(entry: unknown): boolean {
  try {
    validateHeaderName(entry as string)
    return true
  } catch {
    return false
  }
}

/**
 * Lists the entries of an optional list that fail a test.
 *
 * @param option - The option the list was given under.
 * @param list - The value given, which no compiler need have seen.
 * @param refuses - Tells what ends the problem line of one entry, or `undefined` for a sound one.
 * @returns One line for a value that is no array, else one line per refused entry, a hole included.
 */
function listProblems(option: string, list: unknown, refuses: (entry: unknown) => string | undefined): string[] {
  if (!isArray(list)) {
    return [`"${option}" must be an array.`]
  }
  // how: spreading turns a hole into `undefined`, which no test accepts, where a plain walk would skip it
  return [...list].flatMap((entry, index) => {
    const expected = refuses(entry)
    return expected === undefined ? [] : [`"${option}[${index}]" ${expected}`]
  })
}

/**
 * Turns a test of one entry into what {@link listProblems} asks of a list whose every refused entry gets the same line.
 *
 * @param accepts - Tells whether one entry is sound.
 * @param expected - What ends the problem line of a refused entry.
 * @returns The judge of one entry.
 */
function judgedBy(accepts: (entry: unknown) => boolean, expected: string): (entry: unknown) => string | undefined {
  return (entry) => (accepts(entry) ? undefined : expected)
}

/**
 * Judges one entry of the origins: an entry that holds a `*` is read as a pattern and nothing else, so a `*` the grammar refuses is never compared as an origin.
 *
 * @param entry - The entry, which no compiler need have seen.
 * @returns What ends the problem line of a refused entry, or `undefined` for a sound one.
 */
function originRefusal(entry: unknown): string | undefined {
  if (typeof entry === 'string' && entry.includes('*')) {
    return parseOriginPattern(entry) === undefined ? PATTERN_LINE : undefined
  }
  return isSerialisedOrigin(entry) ? undefined : 'must be a serialised origin such as "https://site.example".'
}

/**
 * Builds the test of an origin against every entry of the origins.
 *
 * @param origins - The origins, each an origin or a pattern the options check accepted.
 * @returns A test that holds for an origin listed exactly or matched by a pattern.
 */
function grantsOf(origins: readonly string[]): (origin: string) => boolean {
  const exact = freeze(origins.filter((entry) => !entry.includes('*')))
  const patterns = freeze(origins.flatMap((entry) => parseOriginPattern(entry) ?? []))
  return (origin) => exact.includes(origin) || patterns.some((matches) => matches(origin))
}

/**
 * Reads each option of a cors step once and fills in what was omitted, judging nothing.
 *
 * @param options - The options as given.
 * @returns Every option, given or defaulted.
 */
function fill(options: CorsOptions): Required<CorsOptions> {
  const { origins, methods = ['GET', 'HEAD'], headers = [], maxAgeSeconds = 600, credentials = false } = options
  return { origins, methods, headers, maxAgeSeconds, credentials }
}

/**
 * Lists what is wrong with the options of a cors step whose omitted members were filled in.
 *
 * @param filled - Every option, given or defaulted, which no compiler need have seen.
 * @returns One sentence per problem, in the order origins, methods, headers, max age, credentials.
 */
function problemsOf(filled: Required<CorsOptions>): string[] {
  const { origins, methods, headers, maxAgeSeconds, credentials } = filled
  return [
    ...(isArray(origins) && origins.length > 0
      ? listProblems('origins', origins, originRefusal)
      : ['"origins" must be a non-empty array.']),
    ...listProblems(
      'methods',
      methods,
      judgedBy((entry) => METHODS.includes(entry as string), `must be one of ${METHODS.join(', ')}.`)
    ),
    ...listProblems('headers', headers, judgedBy(isHeaderName, 'must be a header name.')),
    ...integerProblems('maxAgeSeconds', maxAgeSeconds, 0, LONGEST_MAX_AGE),
    ...(typeof credentials === 'boolean' ? [] : ['"credentials" must be a boolean.']),
  ]
}

/**
 * Checks the options of a cors step and prepares what its answers carry.
 *
 * @param options - The options as given, which no compiler need have seen.
 * @returns The origins, whether credentials are granted, and the fixed headers of a granted preflight.
 * @throws {TypeError} Once, naming every faulty option in the order origins, methods, headers, max age, credentials, then every member that is no option.
 */
function planCors(options: CorsOptions): CorsPlan {
  checkOptions('cors', options, OPTIONS, (given) => problemsOf(fill(given as unknown as CorsOptions)))
  const { origins, methods, headers, maxAgeSeconds, credentials } = fill(options)
  return {
    grants: grantsOf(origins),
    credentials,
    preflight: freeze({
      'Access-Control-Allow-Methods': methods.join(', '),
      ...(headers.length > 0 ? { 'Access-Control-Allow-Headers': headers.join(', ') } : {}),
      'Access-Control-Max-Age': `${maxAgeSeconds}`,
      ...(credentials ? { 'Access-Control-Allow-Credentials': 'true' } : {}),
      Vary: 'Origin',
    }),
  }
}

/**
 * Answers preflights itself and marks every response that passes through it, failures included. An origin off the list is never reflected,
 * and an origin a pattern matches is answered with itself, never with the pattern.
 * It tells browsers what to allow; it is not an access control. Throws once at construction, naming every invalid option and every member that is no option: `credential` for `credentials` is refused, where it would otherwise leave credentials ungranted in silence.
 * A preflight is an `OPTIONS` request with an `Origin` and an `Access-Control-Request-Method` header: a listed origin is answered 204 with the grant,
 * any other 403, and the rest of the pipeline does not run. Every other request runs on, and its response gains `Vary: Origin` and, for a listed origin, the grant.
 * Place it ahead of the router, which answers 405 to an `OPTIONS` request no route declares, and outside every step whose answers a browser on another origin must be able to read.
 * A request from an origin off the list still runs and is answered, without the grant, and a client that is no browser ignores the headers altogether: decide who may call a route in a step of your own.
 *
 * @param options - The origins granted, and what a preflight is told about methods, request headers, caching and credentials.
 * @returns The step.
 * @throws {TypeError} `Invalid cors options:` and one line per problem, a member that is no option among them.
 *
 * @example Letting the site's origin read an API with its cookies
 * ```typescript
 * import { cors, startService } from '@hyperfrontend/server'
 *
 * const fromSite = cors({ origins: ['https://site.example'], methods: ['GET', 'POST'], headers: ['Content-Type'], credentials: true })
 * const service = await startService({ port: 8080, steps: [fromSite, api] })
 * // a preflight from https://site.example answers 204 with Access-Control-Allow-Methods: GET, POST
 * // a 401 thrown inside api still carries Access-Control-Allow-Origin, so the page can read it
 * // a preflight from any other origin answers 403, and its other requests gain only Vary: Origin
 * ```
 *
 * @example Granting the previews of a site beside the site itself
 * ```typescript
 * import { cors } from '@hyperfrontend/server'
 *
 * const fromSite = cors({ origins: ['https://www.site.example', 'https://site-*-team.host.example'] })
 * // a request from https://site-4f2a9c1de-team.host.example is answered Access-Control-Allow-Origin: https://site-4f2a9c1de-team.host.example
 * // a request from https://site-4f2a9c1de-team.host.example.attacker.example is not granted
 * // a request from https://site-a.b-team.host.example is not granted: the * never spans a dot
 * ```
 *
 * @example Listing an origin exactly as a browser sends it
 * ```typescript
 * import { cors } from '@hyperfrontend/server'
 *
 * cors({ origins: ['https://site.example/'] })
 * // throws TypeError: Invalid cors options:
 * //   - "origins[0]" must be a serialised origin such as "https://site.example".
 * ```
 */
export function cors(options: CorsOptions): Step {
  const { grants, credentials, preflight } = planCors(options)
  const mark = (response: ServiceResponse, origin: string | undefined): ServiceResponse => {
    let headers = response.headers
    if (origin !== undefined && grants(origin)) {
      headers = setHeader(headers, 'Access-Control-Allow-Origin', origin)
      headers = credentials ? setHeader(headers, 'Access-Control-Allow-Credentials', 'true') : headers
    }
    return { ...response, headers: appendVary(headers, 'Origin') }
  }
  return (request, _context, next) => {
    const { origin } = request.headers
    if (request.method !== 'OPTIONS' || origin === undefined || request.headers['access-control-request-method'] === undefined) {
      return next().then((response) => mark(response, origin))
    }
    if (!grants(origin)) {
      throw httpError(403, 'origin-not-allowed', { Vary: 'Origin' })
    }
    return { status: 204, headers: { 'Access-Control-Allow-Origin': origin, ...preflight }, body: null }
  }
}
