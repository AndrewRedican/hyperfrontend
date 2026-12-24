import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { isSafeInteger, MAX_SAFE_INTEGER } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { checkOptions } from '../service/option-checks'
import { parseOriginPattern } from '../service/origins'
import { createSecret } from './secret'

/** Turns one raw string into a value. A consumer may write its own as a literal of this shape. */
export interface Reader<Value> {
  /** Completes "expected ..." in an issue line, for example `an integer between 1 and 65535`. */
  readonly expected: string
  /** Whether the value is a secret; a secret may not have a fallback. */
  readonly secret: boolean
  /** Returns the value, or `undefined` when the text is malformed. A throw also counts as malformed, and its message is dropped. So does a returned promise: a reader is synchronous. */
  readonly read: (raw: string) => Value | undefined
}

/** A value that prints `[secret]` through `String`, a template, JSON and inspection. `reveal()` is the only way out. */
export interface Secret {
  /** The secret itself. Use it inside a `try` and throw a message of your own: a parser, an argument check or a client library may quote the text it was given, and `runService` prints the message of a failed start. */
  reveal(): string
}

/** What {@link asPort} is told about the ports it accepts. A member that is no option is refused. */
export interface PortOptions {
  /** Whether port 0, which lets the operating system choose, is accepted. */
  readonly allowZero?: boolean
}

/** What {@link asUrl}, {@link asOrigin} and {@link asCorsOrigin} are told about the schemes they accept. A member that is no option is refused. */
export interface SchemeOptions {
  /** Whether plain `http` is accepted for a host that is not a loopback. */
  readonly allowHttp?: boolean
}

/** What {@link asDuration} is told about the durations it accepts. A member that is no option is refused. */
export interface DurationOptions {
  /** The shortest duration accepted, in milliseconds. 0 when omitted. */
  readonly minMs?: number
  /** The longest duration accepted, in milliseconds. No upper bound when omitted. */
  readonly maxMs?: number
}

/** What {@link asSecret} is told about the secrets it accepts. A member that is no option is refused. */
export interface SecretOptions {
  /** The fewest characters a secret may have; 16 when omitted. */
  readonly minLength?: number
}

// note: A port above zero in decimal digits, with no sign, padding, fraction or exponent.
const PORT = /^[1-9][0-9]{0,4}$/

// note: The largest port TCP has.
const MAX_PORT = 65535

// note: A whole count with no padding, then its unit; fifteen digits keep the count itself a safe integer.
const DURATION = /^(0|[1-9][0-9]{0,14})(ms|s|m|h)$/

// note: Milliseconds in one of each unit a duration may be written in.
const UNIT_MILLISECONDS: Readonly<Record<string, number>> = /*#__PURE__*/ freeze({ ms: 1, s: 1000, m: 60000, h: 3600000 })

// note: The units a bound is written in when one divides it exactly, largest first; milliseconds otherwise.
const BOUND_UNITS: readonly string[] = /*#__PURE__*/ freeze(['h', 'm', 's'])

// note: The hosts that never leave the machine, as a parsed URL spells them; plain http to one of them crosses no network.
const LOOPBACK_HOSTS: readonly string[] = /*#__PURE__*/ freeze(['localhost', '127.0.0.1', '[::1]'])

// note: The shortest secret accepted when a declaration names no length.
const DEFAULT_SECRET_LENGTH = 16

// note: The two options of a duration reader.
const DURATION_OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['minMs', 'maxMs'])

// note: The one option of a secret reader.
const SECRET_OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['minLength'])

/**
 * Checks the options of a reader that has one switch: the options are an object, the switch is a boolean when given, and nothing else is a member.
 *
 * @param reader - The function whose options are checked, as a caller writes it.
 * @param options - The options as given, or `undefined` for none.
 * @param name - The one switch the reader has.
 * @returns Whether the switch is on; it is off when omitted.
 * @throws {TypeError} `Invalid <reader> options:` and one line per problem.
 */
function switchOf(reader: string, options: object | undefined, name: string): boolean {
  checkOptions(reader, options ?? {}, [name], (given) =>
    given[name] === undefined || typeof given[name] === 'boolean' ? [] : [`"${name}" must be a boolean.`]
  )
  return (options as Record<string, unknown> | undefined)?.[name] === true
}

/**
 * Receives what a promise an element reader returned rejected with and drops it.
 *
 * @returns Nothing; the handler exists only so that the rejection has one.
 */
const ignoreRejection = (): undefined => undefined

/**
 * Tells a reader from anything else {@link asList} could be handed, by its fields alone:
 * a reader a consumer wrote as a literal carries no mark to look for.
 *
 * @param value - What was given as the reader of one entry.
 * @returns `true` for an object with a string `expected`, a boolean `secret` and a function `read`.
 */
function isReader(value: unknown): value is Reader<unknown> {
  if (typeof value !== 'object' || value === null) return false
  const reader: Partial<Record<keyof Reader<unknown>, unknown>> = value
  return typeof reader.expected === 'string' && typeof reader.secret === 'boolean' && typeof reader.read === 'function'
}

/**
 * Asks the reader of one entry for its value, treating everything but a plain result as a refusal.
 *
 * @param element - The reader of one entry.
 * @param entry - The entry, trimmed and not empty.
 * @returns The value, or `undefined` when the reader refused the entry, threw, or returned a promise.
 */
function readEntry<Value>(element: Reader<Value>, entry: string): Value | undefined {
  try {
    const value: unknown = element.read(entry)
    if (typeof (value as PromiseLike<unknown> | null | undefined)?.then !== 'function')
      return value as Value | undefined
      // why: A reader is synchronous; a promise taken as an entry would later reject unhandled, with a message that may quote the text.
    ;(value as PromiseLike<unknown>).then(undefined, ignoreRejection)
    return undefined
  } catch {
    // why: What a reader throws may quote the text it was given, so only the refusal is kept.
    return undefined
  }
}

/**
 * Parses a text as a URL a service may be pointed at: `https`, or `http`
 * where that is allowed, and no credentials in it. Plain `http` is always
 * accepted for a loopback host, which a parsed URL spells `localhost`,
 * `127.0.0.1` or `[::1]`. It is the one statement of that rule: the readers
 * of this entry and the identity entry's check of a provider's address both
 * run it.
 *
 * @param raw - The text to parse.
 * @param allowHttp - Whether plain `http` is accepted for a host that is not a loopback.
 * @returns The parsed URL, or `undefined` for a text that does not parse or is refused.
 *
 * @example Telling a development address from a deployed one
 * ```typescript
 * parseServiceUrl('http://127.0.0.1:9000/jwks', false)?.href // => 'http://127.0.0.1:9000/jwks'
 * parseServiceUrl('http://issuer.example/jwks', false) // => undefined
 * parseServiceUrl('https://user:pass@issuer.example/jwks', true) // => undefined
 * ```
 */
export function parseServiceUrl(raw: string, allowHttp: boolean): URL | undefined {
  let url: URL
  try {
    url = createURL(raw)
  } catch {
    // why: The parser's error quotes its input, so it is dropped and the text is only reported as malformed.
    return undefined
  }
  const schemeAccepted = url.protocol === 'https:' || (url.protocol === 'http:' && (allowHttp || LOOPBACK_HOSTS.includes(url.hostname)))
  return schemeAccepted && url.username === '' && url.password === '' ? url : undefined
}

/**
 * Reads a text as an origin under the scheme rule of {@link parseServiceUrl}: an origin and nothing more, and no `*` in its host, which no
 * browser sends and a cors step reads as a pattern.
 *
 * @param raw - The text to read.
 * @param allowHttp - Whether plain `http` is accepted for a host that is not a loopback.
 * @returns The serialised origin, or `undefined` for a text that is no such origin.
 */
function readOrigin(raw: string, allowHttp: boolean): string | undefined {
  const url = parseServiceUrl(raw, allowHttp)
  return url !== undefined && url.href === `${url.origin}/` && !url.origin.includes('*') ? url.origin : undefined
}

/**
 * Writes a bound of {@link asDuration} as the reader itself reads one, in the largest unit that divides it exactly.
 *
 * @param milliseconds - The bound, a safe integer that is not negative.
 * @returns The count and its unit: `8784h` for 31622400000, `1500ms` for 1500 and `0ms` for zero.
 */
function writeDuration(milliseconds: number): string {
  // why: every unit divides zero, which is written in the unit the bounds are given in
  const unit = BOUND_UNITS.find((name) => milliseconds > 0 && milliseconds % (UNIT_MILLISECONDS[name] as number) === 0) ?? 'ms'
  return `${milliseconds / (UNIT_MILLISECONDS[unit] as number)}${unit}`
}

/**
 * Says which durations {@link asDuration} accepts, as the words that follow "a duration" in its phrase.
 *
 * @param minMs - The shortest duration accepted, in milliseconds; zero bounds nothing.
 * @param maxMs - The longest duration accepted, in milliseconds; the largest safe integer bounds nothing.
 * @returns The range, the one bound that was given, or the empty string, each with its leading space.
 */
function describeBounds(minMs: number, maxMs: number): string {
  if (minMs > 0 && maxMs < MAX_SAFE_INTEGER) return ` from ${writeDuration(minMs)} to ${writeDuration(maxMs)}`
  if (minMs > 0) return ` of at least ${writeDuration(minMs)}`
  return maxMs < MAX_SAFE_INTEGER ? ` of at most ${writeDuration(maxMs)}` : ''
}

/**
 * Reads a TCP port written in decimal digits: 1 to 65535, and 0 only with `allowZero`.
 *
 * A sign, a decimal point, an exponent, a hexadecimal form, padding zeros and
 * surrounding whitespace are all refused, so `080` and `1e3` are not ports.
 *
 * @param options - Whether port 0 is accepted; it is not when omitted.
 * @returns A frozen reader that yields the port as a number.
 * @throws {TypeError} `Invalid asPort options:` and one line per problem: `allowZero` given as anything but a boolean, and each member that is no option.
 *
 * @example Declaring a port the operating system may choose
 * ```typescript
 * import { asPort, defineEnvironment, optional } from '@hyperfrontend/server/environment'
 *
 * const environment = defineEnvironment({ http: { PORT: optional(asPort({ allowZero: true }), 8080) } })
 * environment.load({ PORT: '0' }).http.PORT // => 0
 * environment.load({}).http.PORT // => 8080
 * ```
 */
export function asPort(options?: PortOptions): Reader<number> {
  const allowZero = switchOf('asPort', options, 'allowZero')
  return freeze({
    expected: `an integer between ${allowZero ? 0 : 1} and ${MAX_PORT}`,
    secret: false,
    read: (raw: string) => ((allowZero && raw === '0') || (PORT.test(raw) && Number(raw) <= MAX_PORT) ? Number(raw) : undefined),
  })
}

/**
 * Reads an absolute `https` URL without credentials, returned as its normalised string.
 * Plain `http` is accepted for a loopback host, and anywhere with `allowHttp`.
 *
 * The value is a string because a URL object stays mutable even when frozen.
 *
 * @param options - Whether plain `http` is accepted for every host; it is not when omitted.
 * @returns A frozen reader that yields the URL's normalised text.
 * @throws {TypeError} `Invalid asUrl options:` and one line per problem: `allowHttp` given as anything but a boolean, and each member that is no option.
 *
 * @example Reading an identity provider's address
 * ```typescript
 * import { asUrl } from '@hyperfrontend/server/environment'
 *
 * asUrl().read('https://issuer.example/realms/main') // => 'https://issuer.example/realms/main'
 * asUrl().read('http://issuer.example/') // => undefined
 * asUrl().read('http://localhost:8080/') // => 'http://localhost:8080/'
 * ```
 */
export function asUrl(options?: SchemeOptions): Reader<string> {
  const allowHttp = switchOf('asUrl', options, 'allowHttp')
  return freeze({
    expected: `${allowHttp ? 'an http or https' : 'an https'} URL without credentials`,
    secret: false,
    read: (raw: string) => parseServiceUrl(raw, allowHttp)?.href,
  })
}

/**
 * Reads a URL that is exactly an origin (scheme, host, optional port), returned
 * as the serialised origin. The same scheme rule as {@link asUrl}.
 *
 * A path, a query or a fragment is refused, an empty one included, and so is a
 * host that holds a `*`, which no browser sends: {@link asCorsOrigin} reads
 * one as a pattern. What comes back is the form a browser sends in its
 * `Origin` header: no trailing slash, and no port when the port is the
 * scheme's default.
 *
 * @param options - Whether plain `http` is accepted for every host; it is not when omitted.
 * @returns A frozen reader that yields the serialised origin.
 * @throws {TypeError} `Invalid asOrigin options:` and one line per problem: `allowHttp` given as anything but a boolean, and each member that is no option.
 *
 * @example Reading the origin of the site that calls a service
 * ```typescript
 * import { asOrigin } from '@hyperfrontend/server/environment'
 *
 * asOrigin().read('https://site.example:443/') // => 'https://site.example'
 * asOrigin().read('https://site.example/app') // => undefined
 * ```
 */
export function asOrigin(options?: SchemeOptions): Reader<string> {
  const allowHttp = switchOf('asOrigin', options, 'allowHttp')
  return freeze({
    expected: `${allowHttp ? 'an http or https' : 'an https'} origin (scheme, host and optional port)`,
    secret: false,
    read: (raw: string) => readOrigin(raw, allowHttp),
  })
}

/**
 * Reads one origin a cors step may grant: an origin as {@link asOrigin} reads it, or an origin pattern, an origin whose host holds one `*`
 * inside its first label, such as `https://docs-*-team.host.example`. The same scheme rule as {@link asUrl}; a pattern is never a loopback,
 * so an `http` one needs `allowHttp`.
 *
 * An origin comes back serialised, as {@link asOrigin} returns it. A pattern comes back as written, and is accepted only when written as a
 * browser serialises an origin: lower case, no default port, no trailing slash. The `*` stands for one or more letters, digits or hyphens
 * and never a dot. A pattern on a domain many parties share grants every one of them, and no reader can tell such a domain apart.
 *
 * @param options - Whether plain `http` is accepted for every host; it is not when omitted.
 * @returns A frozen reader that yields the serialised origin or the pattern, ready to be listed in a cors step's origins.
 * @throws {TypeError} `Invalid asCorsOrigin options:` and one line per problem: `allowHttp` given as anything but a boolean, and each member that is no option.
 *
 * @example Reading the site and its previews
 * ```typescript
 * import { asCorsOrigin, asList } from '@hyperfrontend/server/environment'
 *
 * const origins = asList(asCorsOrigin())
 * origins.read('https://www.site.example:443, https://site-*-team.host.example')
 * // => ['https://www.site.example', 'https://site-*-team.host.example']
 * origins.read('http://site-*-team.host.example') // => undefined
 * origins.read('https://site.*.example') // => undefined
 * origins.read('*') // => undefined
 * ```
 */
export function asCorsOrigin(options?: SchemeOptions): Reader<string> {
  const allowHttp = switchOf('asCorsOrigin', options, 'allowHttp')
  return freeze({
    expected: `${allowHttp ? 'an http or https' : 'an https'} origin (scheme, host and optional port), or one whose host holds one "*" in its first label`,
    secret: false,
    read: (raw: string) => {
      if (!raw.includes('*')) return readOrigin(raw, allowHttp)
      return parseOriginPattern(raw) !== undefined && (allowHttp || raw.startsWith('https:')) ? raw : undefined
    },
  })
}

/**
 * Reads `250ms`, `30s`, `5m` or `1h` as milliseconds, within the bounds it is given.
 *
 * The count is a whole number without padding, and the unit is required, so
 * a bare `30` is refused instead of being guessed at. A duration shorter than
 * `minMs` or longer than `maxMs` is refused like any other malformed value,
 * and the phrase of the reader names the bounds it was given.
 *
 * @param options - The shortest and the longest duration accepted; every duration is accepted when omitted.
 * @returns A frozen reader that yields a whole number of milliseconds.
 * @throws {TypeError} `Invalid asDuration options:` and one line per problem: `minMs` or `maxMs` that is not a non-negative safe integer, `minMs` above `maxMs`, and each member that is no option.
 *
 * @example Reading a refresh interval
 * ```typescript
 * import { asDuration } from '@hyperfrontend/server/environment'
 *
 * asDuration().read('5m') // => 300000
 * asDuration().read('30') // => undefined
 * ```
 *
 * @example Refusing an interval no timer can be set to
 * ```typescript
 * import { asDuration } from '@hyperfrontend/server/environment'
 *
 * const interval = asDuration({ minMs: 1, maxMs: 86400000 })
 * interval.read('0ms') // => undefined
 * interval.read('24h') // => 86400000
 * interval.expected // => 'a duration from 1ms to 24h such as 250ms, 30s, 5m or 1h'
 * ```
 */
export function asDuration(options?: DurationOptions): Reader<number> {
  const minMs = options?.minMs ?? 0
  const maxMs = options?.maxMs ?? MAX_SAFE_INTEGER
  checkOptions('asDuration', options ?? {}, DURATION_OPTIONS, () => {
    const bounds = [
      ...(isSafeInteger(minMs) && minMs >= 0 ? [] : ['"minMs" must be a non-negative safe integer.']),
      ...(isSafeInteger(maxMs) && maxMs >= 0 ? [] : ['"maxMs" must be a non-negative safe integer.']),
    ]
    // why: the two bounds are compared only when each is sound, so one wrong bound is one line
    return bounds.length === 0 && minMs > maxMs ? ['"minMs" must not exceed "maxMs".'] : bounds
  })
  return freeze({
    expected: `a duration${describeBounds(minMs, maxMs)} such as 250ms, 30s, 5m or 1h`,
    secret: false,
    read: (raw: string) => {
      const match = DURATION.exec(raw)
      if (match === null) return undefined
      // why: the pattern captures both groups whenever it matches and admits no unit outside the table
      const milliseconds = Number(match[1]) * (UNIT_MILLISECONDS[match[2] as string] as number)
      // why: no bound is past the largest safe integer, so a product past it, which may have lost precision, is refused here as well
      return milliseconds >= minMs && milliseconds <= maxMs ? milliseconds : undefined
    },
  })
}

/**
 * Reads a secret of at least `minLength` characters, 16 when omitted, wrapped
 * so that it cannot be printed by accident.
 *
 * The reader is marked as a secret, so a declaration that gives it a fallback
 * is refused: a default secret must never be written in source.
 *
 * @param options - The fewest characters a secret may have.
 * @returns A frozen reader that yields the wrapped secret.
 * @throws {TypeError} `Invalid asSecret options:` and one line per problem: `minLength` that is not a positive integer, and each member that is no option.
 *
 * @example Reading a service key
 * ```typescript
 * import { asSecret, defineEnvironment, required } from '@hyperfrontend/server/environment'
 *
 * const environment = defineEnvironment({ service: { SERVICE_KEY: required(asSecret({ minLength: 32 })) } })
 * const { SERVICE_KEY } = environment.load({ SERVICE_KEY: 'a-key-of-thirty-two-characters-ok' }).service
 * String(SERVICE_KEY) // => '[secret]'
 * SERVICE_KEY.reveal() // => 'a-key-of-thirty-two-characters-ok'
 * ```
 */
export function asSecret(options?: SecretOptions): Reader<Secret> {
  const minLength = options?.minLength ?? DEFAULT_SECRET_LENGTH
  checkOptions('asSecret', options ?? {}, SECRET_OPTIONS, () =>
    isSafeInteger(minLength) && minLength >= 1 ? [] : ['"minLength" must be a positive integer.']
  )
  return freeze({
    expected: `a secret of at least ${minLength} characters`,
    secret: true,
    read: (raw: string) => (raw.length >= minLength ? createSecret(raw) : undefined),
  })
}

/**
 * Reads any non-empty text, as it is: nothing is trimmed.
 *
 * @returns A frozen reader that yields the text.
 *
 * @example Reading a host name
 * ```typescript
 * import { asText } from '@hyperfrontend/server/environment'
 *
 * asText().read('0.0.0.0') // => '0.0.0.0'
 * asText().read('') // => undefined
 * ```
 */
export function asText(): Reader<string> {
  return freeze({ expected: 'non-empty text', secret: false, read: (raw: string) => (raw === '' ? undefined : raw) })
}

/**
 * Reads a comma-separated list, each entry read by another reader.
 *
 * Each entry is trimmed of the white space around it and then handed to the
 * element's reader. One entry the reader refuses makes the whole value
 * malformed, and so does an empty entry: a trailing comma, a doubled comma and
 * a value of spaces alone are all refused, so there is no empty list. The list
 * is a secret when its element is one. An element whose values may hold a
 * comma cannot be listed.
 *
 * @param element - The reader of one entry.
 * @returns A frozen reader that yields a frozen array in the order written, repeats kept.
 * @throws {TypeError} When `element` is no reader: a string `expected`, a boolean `secret` and a function `read`.
 *
 * @example Reading the origins that may call a service
 * ```typescript
 * import { asList, asOrigin } from '@hyperfrontend/server/environment'
 *
 * const origins = asList(asOrigin())
 * origins.read('https://site.example, https://admin.site.example') // => ['https://site.example', 'https://admin.site.example']
 * origins.read('https://site.example,') // => undefined
 * origins.expected // => 'a comma-separated list, each entry an https origin (scheme, host and optional port)'
 * ```
 */
export function asList<Value>(element: Reader<Value>): Reader<readonly Value[]> {
  if (!isReader(element)) {
    throw createTypeError('asList: the element must be a reader, with a string "expected", a boolean "secret" and a function "read".')
  }
  return freeze({
    expected: `a comma-separated list, each entry ${element.expected}`,
    secret: element.secret,
    read: (raw: string) => {
      const values: Value[] = []
      for (const entry of raw.split(',')) {
        const text = entry.trim()
        const value = text === '' ? undefined : readEntry(element, text)
        if (value === undefined) return undefined
        values.push(value)
      }
      return freeze(values)
    },
  })
}
