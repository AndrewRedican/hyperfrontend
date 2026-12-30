import type { Step, TrustedProxyHops } from './contract'
import type { ServiceOptions } from './service'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { LONGEST_TIMER_MS } from './clock'
import { checkOptions, integerProblems, isIntegerBetween } from './option-checks'

/** The options of a service with every bound filled in. */
export interface ResolvedServiceOptions {
  /** The pipeline, outermost first, copied when the options were resolved. */
  readonly steps: readonly Step[]
  /** The port to bind; 0 lets the operating system choose. */
  readonly port: number
  /** The interface to bind, or `undefined` for every interface. */
  readonly host: string | undefined
  /** The cap of the body's buffering readers when a call gives none, in bytes. */
  readonly bodyBytes: number
  /** Time allowed for a complete header block, in milliseconds. */
  readonly headersTimeoutMs: number
  /** Time allowed to receive one whole request once its head has arrived, in milliseconds. */
  readonly requestTimeoutMs: number
  /** How long the listener may wait on the client for the next byte of a body it is reading, in milliseconds. */
  readonly readIdleTimeoutMs: number
  /** How long an idle kept-alive connection stays open, in milliseconds. */
  readonly keepAliveTimeoutMs: number
  /** How long a response write may wait for the client to take bytes, in milliseconds. */
  readonly writeIdleTimeoutMs: number
  /** How long a stream body may give no byte while nothing else is waited on, in milliseconds. */
  readonly streamIdleTimeoutMs: number
  /** How long a shutdown lets requests in flight run, in milliseconds. */
  readonly graceMs: number
  /** How long the end of an answer to a request still arriving is held back, in milliseconds; 0 holds nothing. */
  readonly lingerMs: number
  /** How many forwarding hops are believed when the client's address is read: a number, or a function that chooses per request. */
  readonly trustedProxyHops: TrustedProxyHops
}

// note: Every option a service has, in the order its problems are listed.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze([
  'steps',
  'port',
  'host',
  'bodyBytes',
  'headersTimeoutMs',
  'requestTimeoutMs',
  'readIdleTimeoutMs',
  'keepAliveTimeoutMs',
  'writeIdleTimeoutMs',
  'streamIdleTimeoutMs',
  'graceMs',
  'lingerMs',
  'trustedProxyHops',
])

// note: The six times a positive whole number of milliseconds is asked of, in the order their problems are listed.
const TIMEOUTS = /*#__PURE__*/ freeze([
  'headersTimeoutMs',
  'requestTimeoutMs',
  'readIdleTimeoutMs',
  'keepAliveTimeoutMs',
  'writeIdleTimeoutMs',
  'streamIdleTimeoutMs',
] as const)

/**
 * Reads each option once and fills in the default of every bound that was left `undefined`, judging nothing.
 *
 * @param options - The options as the service gave them.
 * @returns Every option, given or defaulted.
 */
function fill(options: ServiceOptions): ResolvedServiceOptions {
  const {
    steps,
    port,
    host,
    bodyBytes = 65536,
    headersTimeoutMs = 10000,
    requestTimeoutMs = 60000,
    readIdleTimeoutMs = 60000,
    keepAliveTimeoutMs = 5000,
    writeIdleTimeoutMs = 30000,
    streamIdleTimeoutMs = 60000,
    graceMs = 10000,
    lingerMs = 5000,
    trustedProxyHops = 0,
  } = options
  return {
    steps,
    port,
    host,
    bodyBytes,
    headersTimeoutMs,
    requestTimeoutMs,
    readIdleTimeoutMs,
    keepAliveTimeoutMs,
    writeIdleTimeoutMs,
    streamIdleTimeoutMs,
    graceMs,
    lingerMs,
    trustedProxyHops,
  }
}

/**
 * Lists what is wrong with the options of a service whose omitted bounds were filled in.
 *
 * @param filled - Every option, given or defaulted, which no compiler need have seen.
 * @returns One sentence per problem, in the order of the options.
 */
function problemsOf(filled: ResolvedServiceOptions): string[] {
  const { steps, host, bodyBytes } = filled
  const invalid = TIMEOUTS.filter((name) => !isIntegerBetween(filled[name], 1, LONGEST_TIMER_MS))
  return [
    ...(isArray(steps) && steps.every((step) => typeof step === 'function') ? [] : ['"steps" must be an array of functions.']),
    ...integerProblems('port', filled.port, 0, 65535),
    ...(host === undefined || (typeof host === 'string' && host !== '') ? [] : ['"host" must be a non-empty string.']),
    // why: the body's readers take a safe integer as their limit, so a larger cap would fail every read that relies on it
    ...(isSafeInteger(bodyBytes) && bodyBytes >= 0 ? [] : ['"bodyBytes" must be a non-negative integer.']),
    ...invalid.map((name) => `"${name}" must be a positive integer.`),
    ...(isIntegerBetween(filled.graceMs, 0, LONGEST_TIMER_MS) ? [] : ['"graceMs" must be a non-negative integer.']),
    ...integerProblems('lingerMs', filled.lingerMs, 0, 60000),
    ...(typeof filled.trustedProxyHops === 'function' || isIntegerBetween(filled.trustedProxyHops, 0, 16)
      ? []
      : ['"trustedProxyHops" must be an integer between 0 and 16, or a function.']),
  ]
}

/**
 * Fills in the default of every bound a service did not set and validates the whole, before any server exists.
 * A bound left `undefined` takes its default; anything else is judged as given. A member that is no option is refused by its name, so a mistyped bound never takes its default in silence.
 *
 * @param options - The options as the service gave them.
 * @returns The options with every bound present, frozen, with a frozen copy of the steps.
 * @throws {TypeError} One error whose message is `Invalid service options:` followed by one line per problem, in a fixed order, a member that is no option last. No line holds an offending value.
 *
 * @example Reading the defaults of a service that set none
 * ```typescript
 * const resolved = resolveServiceOptions({ steps: [], port: 0 })
 * resolved.bodyBytes // 65536
 * resolved.requestTimeoutMs // 60000
 * resolved.streamIdleTimeoutMs // 60000, so a stream that gives no byte for a minute is cut unless a route raises it
 * ```
 *
 * @example Every problem arrives in one error
 * ```typescript
 * resolveServiceOptions({ steps: [], port: -1, graceMs: 1.5 })
 * // throws TypeError: Invalid service options:
 * //   - "port" must be an integer between 0 and 65535.
 * //   - "graceMs" must be a non-negative integer.
 * ```
 */
export function resolveServiceOptions(options: ServiceOptions): ResolvedServiceOptions {
  checkOptions('service', options, OPTIONS, (given) => problemsOf(fill(given as unknown as ServiceOptions)))
  const filled = fill(options)
  return freeze({ ...filled, steps: freeze([...filled.steps]) })
}
