import type { Reader, Secret, Variable } from '@hyperfrontend/server/environment'
import type { LineVariables } from '@hyperfrontend/server/lines'
import type { ShieldVariables } from '@hyperfrontend/server/shield'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { asOrigin, asPort, asText, optional, required } from '@hyperfrontend/server/environment'
import { lineVariables } from '@hyperfrontend/server/lines'
import { shieldVariables } from '@hyperfrontend/server/shield'
import { PLAIN_HTTP_HOSTS } from './upstreams'

// note: A whole number as a variable writes it: digits alone, no sign, no padding.
const DIGITS = /^(?:0|[1-9][0-9]{0,8})$/

// note: One label of a host name, and the rules of the whole: at most 253 characters, and a last label that is not all digits, which would make it an address.
const LABEL = /^[a-z0-9-]{1,63}$/
const ALL_DIGITS = /^[0-9]+$/
const LONGEST_HOST = 253

// note: A key the forward step takes: 32 to 512 visible ASCII characters.
const KEY = /^[!-~]{32,512}$/

/** Where the gateway listens, and how many proxies in front of it are believed. */
export type HttpVariables = {
  /** The port it listens on. */
  readonly PORT: Variable<number>
  /** The interface it listens on: every IPv6 and IPv4 interface by default. */
  readonly HOST: Variable<string>
  /** How many forwarded entries of a request the kernel believes, so that the client's address is the one every limit and the shield see. */
  readonly GATEWAY_TRUSTED_PROXY_HOPS: Variable<number>
}

/** How much one client may ask, and how many bytes each service's answers may carry. */
export type LimitVariables = {
  /** How many requests one address may make a minute, whichever service they are for. */
  readonly GATEWAY_REQUESTS_PER_MINUTE: Variable<number>
  /** How many bytes of answers the run-state service may send in any sixty minutes. */
  readonly GATEWAY_BYTES_PER_HOUR_RUN_STATE: Variable<number>
  /** How many bytes of answers the statistics service may send in any sixty minutes. */
  readonly GATEWAY_BYTES_PER_HOUR_STATISTICS: Variable<number>
  /** How many bytes of answers the feedback service may send in any sixty minutes. */
  readonly GATEWAY_BYTES_PER_HOUR_FEEDBACK: Variable<number>
}

/** Where the run-state service is, the public name its requests are sent to, and the key it knows the gateway by. */
export type RunStateVariables = {
  /** Its origin. */
  readonly GATEWAY_ORIGIN_RUN_STATE: Variable<string>
  /** The host a request for it names. */
  readonly GATEWAY_HOST_RUN_STATE: Variable<string>
  /** The key sent to it, or null before one is set. */
  readonly GATEWAY_KEY_RUN_STATE: Variable<Secret | null>
}

/** Where the statistics service is, the public name its requests are sent to, and the key it knows the gateway by. */
export type StatisticsVariables = {
  /** Its origin. */
  readonly GATEWAY_ORIGIN_STATISTICS: Variable<string>
  /** The host a request for it names. */
  readonly GATEWAY_HOST_STATISTICS: Variable<string>
  /** The key sent to it, or null before one is set. */
  readonly GATEWAY_KEY_STATISTICS: Variable<Secret | null>
}

/** Where the feedback service is, the public name its requests are sent to, and the key it knows the gateway by. */
export type FeedbackVariables = {
  /** Its origin. */
  readonly GATEWAY_ORIGIN_FEEDBACK: Variable<string>
  /** The host a request for it names. */
  readonly GATEWAY_HOST_FEEDBACK: Variable<string>
  /** The key sent to it, or null before one is set. */
  readonly GATEWAY_KEY_FEEDBACK: Variable<Secret | null>
}

/** The variables the gateway reads, by group. */
export type GatewayEnvironment = {
  /** Where it listens. */
  readonly http: HttpVariables
  /** How much one client may ask, and each service's budget of answer bytes. */
  readonly limits: LimitVariables
  /** The run-state service behind it. */
  readonly runState: RunStateVariables
  /** The statistics service behind it. */
  readonly statistics: StatisticsVariables
  /** The feedback service behind it. */
  readonly feedback: FeedbackVariables
  /** Where its central shield is, and its key there. */
  readonly shield: ShieldVariables
  /** Where its lines are kept beside its standard output, and its key there. */
  readonly logs: LineVariables
}

/**
 * Reads a whole number between two bounds, both included, written in digits alone.
 *
 * @param least - The least it may be.
 * @param most - The most it may be.
 * @returns A frozen reader that yields the number.
 *
 * @example Reading how many proxies are believed
 * ```typescript
 * asCount(0, 16).read('2') // => 2
 * asCount(0, 16).read('17') // => undefined
 * asCount(0, 16).read('02') // => undefined
 * ```
 */
export function asCount(least: number, most: number): Reader<number> {
  return freeze({
    expected: `a whole number between ${least} and ${most}`,
    secret: false,
    read: (raw: string): number | undefined => {
      const count = DIGITS.test(raw) ? Number(raw) : -1
      return count >= least && count <= most ? count : undefined
    },
  })
}

/**
 * Reads the origin of a service behind the gateway: `https` anywhere, plain `http` only on loopback or on the platform's private network,
 * which are the only places the forward step dials it.
 *
 * @returns A frozen reader that yields the serialised origin.
 *
 * @example Reading an upstream on the private network, and one on the internet over plain http
 * ```typescript
 * asUpstreamOrigin().read('http://run-state.railway.internal:8080') // => 'http://run-state.railway.internal:8080'
 * asUpstreamOrigin().read('http://run-state.example') // => undefined
 * ```
 */
export function asUpstreamOrigin(): Reader<string> {
  const secure = asOrigin()
  const plain = asOrigin({ allowHttp: true })
  return freeze({
    expected: 'an https origin, or an http origin on loopback or the private network',
    secret: false,
    read: (raw: string): string | undefined => {
      const admitted = secure.read(raw)
      if (admitted !== undefined) return admitted
      const origin = plain.read(raw)
      if (origin === undefined) return undefined
      const { hostname } = createURL(origin)
      return PLAIN_HTTP_HOSTS.some((suffix) => hostname.endsWith(suffix) && hostname.length > suffix.length) ? origin : undefined
    },
  })
}

/**
 * Reads the host a request for one service names: a lower-case DNS name without a port, as the host table holds it.
 *
 * @returns A frozen reader that yields the name.
 *
 * @example Reading a public name, and one with a port
 * ```typescript
 * asHostName().read('runs.hyperfrontend.dev') // => 'runs.hyperfrontend.dev'
 * asHostName().read('runs.hyperfrontend.dev:443') // => undefined
 * ```
 */
export function asHostName(): Reader<string> {
  return freeze({
    expected: 'a lower-case host name without a port',
    secret: false,
    read: (raw: string): string | undefined => {
      const labels = raw.split('.')
      const named =
        raw.length <= LONGEST_HOST && labels.every((label) => LABEL.test(label) && !label.startsWith('-') && !label.endsWith('-'))
      return named && !ALL_DIGITS.test(labels[labels.length - 1] as string) ? raw : undefined
    },
  })
}

/**
 * Reads the key a service knows the gateway by: 32 to 512 visible characters. The key is optional, so that the gateway forwards before the
 * keys are set, and the kernel refuses a secret with a fallback: this reader is declared no secret and keeps the text behind `reveal`, as a
 * secret is.
 *
 * @returns A frozen reader that yields the key.
 *
 * @example
 * ```typescript
 * asUpstreamKey().read('k'.repeat(32))?.reveal() // => 'kkkk...'
 * asUpstreamKey().read('short') // => undefined
 * ```
 */
export function asUpstreamKey(): Reader<Secret> {
  return freeze({
    expected: 'a key of 32 to 512 visible characters',
    secret: false,
    read: (raw: string): Secret | undefined => (KEY.test(raw) ? freeze({ reveal: () => raw }) : undefined),
  })
}

/**
 * Declares the variables the gateway reads, by group: where it listens and how many proxies stand in front of it, how many requests one
 * address may make and how many bytes each service's answers may carry, where each service behind it is with the public name it answers for and its key there, and where the shield and the log
 * store are.
 *
 * @returns The declaration, for the kernel's environment.
 *
 * @example Declaring the gateway's environment
 * ```typescript
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 *
 * defineEnvironment(environmentShape()).variables.map(({ name }) => name)
 * // => ['PORT', 'HOST', 'GATEWAY_TRUSTED_PROXY_HOPS', 'GATEWAY_REQUESTS_PER_MINUTE', 'GATEWAY_BYTES_PER_HOUR_RUN_STATE', ...]
 * ```
 */
export function environmentShape(): GatewayEnvironment {
  return {
    http: {
      // why: port 0 is allowed so that a spec can let the operating system pick a free port
      PORT: optional(asPort({ allowZero: true }), 8080),
      // why: a platform's private network may reach the service over IPv6 alone, and `::` takes IPv4 too
      HOST: optional(asText(), '::'),
      // why: the platform's edge hands every request an X-Forwarded-For of exactly the client and the edge's own address, measured, so the client is two hops back
      GATEWAY_TRUSTED_PROXY_HOPS: optional(asCount(0, 16), 2),
    },
    limits: {
      // why: one address may read each service 600 times a minute and write run-state 600 times a minute under its credential, so the gateway's count over every service lets each one's own limit refuse first and bounds what neither counts, a badge or a path no route claims
      GATEWAY_REQUESTS_PER_MINUTE: optional(asCount(1, 1000000), 1200),
      // why: response bytes are the one cost a flood can raise past the compute ceiling; measured over the seven days to 2026-12-24, the busiest hour of public egress was 22 MB for run-state and 6 MB for statistics, so 128 MiB each leaves a busy day room and bounds a flood at about 3 GiB a day for each
      GATEWAY_BYTES_PER_HOUR_RUN_STATE: optional(asCount(1, 999999999), 134217728),
      GATEWAY_BYTES_PER_HOUR_STATISTICS: optional(asCount(1, 999999999), 134217728),
      // why: the feedback service takes 1,200 submissions an hour in all and answers each, or its refusal, in a few hundred bytes, so 16 MiB is tens of thousands of answers an hour and bounds a flood at under 400 MiB a day; not measured yet, as nothing had been sent to it when it was set
      GATEWAY_BYTES_PER_HOUR_FEEDBACK: optional(asCount(1, 999999999), 16777216),
    },
    runState: {
      GATEWAY_ORIGIN_RUN_STATE: required(asUpstreamOrigin()),
      GATEWAY_HOST_RUN_STATE: required(asHostName()),
      // why: the service is reached before it requires the key, so the gateway forwards without one until it is set
      GATEWAY_KEY_RUN_STATE: optional<Secret | null>(asUpstreamKey(), null),
    },
    statistics: {
      GATEWAY_ORIGIN_STATISTICS: required(asUpstreamOrigin()),
      GATEWAY_HOST_STATISTICS: required(asHostName()),
      // why: the service is reached before it requires the key, so the gateway forwards without one until it is set
      GATEWAY_KEY_STATISTICS: optional<Secret | null>(asUpstreamKey(), null),
    },
    feedback: {
      GATEWAY_ORIGIN_FEEDBACK: required(asUpstreamOrigin()),
      GATEWAY_HOST_FEEDBACK: required(asHostName()),
      // why: the service is reached before it requires the key, so the gateway forwards without one until it is set
      GATEWAY_KEY_FEEDBACK: optional<Secret | null>(asUpstreamKey(), null),
    },
    // why: without both variables the gateway keeps its exclusions in the process, as it does in development and under its specs
    shield: shieldVariables(),
    // why: without both variables the gateway writes to its standard output alone, as it does in development and under its specs
    logs: lineVariables(),
  }
}
