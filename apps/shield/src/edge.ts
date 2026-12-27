import type { Exclusion } from '@hyperfrontend/server/shield'
import type { EdgeSettings } from './settings'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { entries, freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { parseRange } from '@hyperfrontend/server/shield'

/** One edge rule as the platform keeps it. Only `description`, `priority` and `id` are read; the rest is carried as it is. */
export interface EdgeRule {
  /** The platform's id, absent on a rule not yet written. */
  readonly id?: string
  /** The rule's name. The shield's start with `shield:`. */
  readonly description?: string
  /** Its place: lower runs first. */
  readonly priority: number
  /** Every other member, as the platform gave it. */
  readonly [member: string]: unknown
}

/** A service's edge rules. */
export interface EdgeRuleset {
  /** The schema: 1. */
  readonly version: 1
  /** The rules. */
  readonly rules: readonly EdgeRule[]
}

/** What one push of the edge did for each service. */
export interface EdgeOutcome {
  /** The service's name. */
  readonly name: string
  /** `written` when its rules changed, `same` when they already said this. */
  readonly result: 'written' | 'same'
  /** How many ranges the shield's rules hold. */
  readonly ranges: number
  /** How many IPv4 exclusions did not fit. */
  readonly left: number
}

/** A call to the platform's GraphQL endpoint. */
export interface EdgeCall {
  /** Always `POST`. */
  readonly method: 'POST'
  /** The token and the content type. */
  readonly headers: Readonly<Record<string, string>>
  /** The query and its variables, as JSON. */
  readonly body: string
  /** Aborts the call. */
  readonly signal: AbortSignal
}

/** The transport of a GraphQL call. */
export type EdgeFetch = (url: string, call: EdgeCall) => Promise<Response>

/** A service's planned rules. */
export interface EdgePlan {
  /** The ruleset to write. */
  readonly ruleset: EdgeRuleset
  /** How many ranges the shield's rules hold. */
  readonly ranges: number
  /** How many IPv4 exclusions did not fit. */
  readonly left: number
}

/** A GraphQL answer, as much of it as the shield reads. */
interface GraphAnswer {
  /** The data, when the call succeeded. */
  readonly data?: Record<string, unknown> | null
  /** The errors, when it did not. */
  readonly errors?: unknown
}

/** One error of a GraphQL answer, as much of it as the shield reads. */
interface GraphError {
  /** What the platform says went wrong. */
  readonly message?: unknown
}

/** The cause of a call that failed, as much of it as the shield reads. */
interface CallCause {
  /** The status or the error of an answer the shield cannot use, or the code of a transport's fault. */
  readonly code?: unknown
}

/** The service instance the read answers, as much of it as the shield reads. */
interface EdgeInstance {
  /** The service's edge configuration, `null` before it has one. */
  readonly edgeConfig?: EdgeConfigAnswer | null
}

/** A service's edge configuration, as much of it as the shield reads. */
interface EdgeConfigAnswer {
  /** The rules, `null` for none. */
  readonly edgeRules?: unknown
}

// note: What marks a rule as the shield's own.
const OWN = 'shield:'

// note: The platform's bounds: entries of one `in` list, clauses of one rule, bytes of a whole ruleset; the shield keeps a margin under the last.
const PER_LIST = 64
const PER_RULE = 32
const MOST_BYTES = 60000

// note: The most rules the shield takes of a service's allowance.
const MOST_OWN_RULES = 2

// note: The status an excluded client is refused with at the edge, the same as the kernel's step answers.
const REFUSED = 403

// note: The read of a service's rules, and the write that replaces them whole.
const READ =
  'query Edge($serviceId: String!, $environmentId: String!) { serviceInstance(serviceId: $serviceId, environmentId: $environmentId) { edgeConfig { edgeRules } } }'
const WRITE = 'mutation Rules($input: UpdateServiceEdgeRulesInput!) { updateServiceEdgeRules(input: $input) { id } }'

// note: The headers the platform states a token's allowance in, and the name each takes on the line of a turn. A 200 carries the policy alone.
const ALLOWANCE: readonly (readonly [header: string, name: string])[] = [
  ['ratelimit-policy', 'rate-policy'],
  ['x-ratelimit-limit', 'rate-limit'],
  ['x-ratelimit-remaining', 'rate-remaining'],
  ['x-ratelimit-reset', 'rate-reset'],
  ['retry-after', 'retry-after'],
]

// note: The most of the platform's own error a line keeps, so that one service's does not push the others off it.
const MOST_REASON = 64

/**
 * Cuts a list into pieces of at most some length.
 *
 * @param items - The list.
 * @param size - The most per piece.
 * @returns The pieces, in order.
 */
function chunks<Item>(items: readonly Item[], size: number): Item[][] {
  const pieces: Item[][] = []
  for (let start = 0; start < items.length; start += size) {
    pieces.push(items.slice(start, start + size))
  }
  return pieces
}

/**
 * Builds the shield's rules for some ranges.
 *
 * @param ranges - The ranges, as many as the rules may hold.
 * @param first - The priority of the first rule.
 * @returns The rules, one per 2048 ranges.
 */
function ownRules(ranges: readonly string[], first: number): EdgeRule[] {
  const rules = chunks(ranges, PER_LIST * PER_RULE)
  return rules.map((held, index) => {
    const clauses = chunks(held, PER_LIST).map((value) => ({ attr: 'ipv4.src', op: 'in', value }))
    return {
      description: `${OWN} excluded addresses, ${index + 1} of ${rules.length}`,
      priority: first + index,
      enabled: true,
      if: clauses.length === 1 ? clauses[0] : { or: clauses },
      then: { action: 'block', params: { status: REFUSED } },
    }
  })
}

/**
 * Plans a service's edge rules: every rule that is not the shield's, as it stands, then the shield's own blocks for the newest IPv4
 * exclusions in force, as many as fit in the rules the allowance leaves and in the platform's size bound.
 *
 * @param standing - The service's rules as they stand, or `null` for none.
 * @param exclusions - The exclusions in force, newest first.
 * @param allowance - How many rules the plan allows one service.
 * @returns The ruleset to write, how many ranges it holds and how many were left out.
 *
 * @example Planning for a service without rules
 * ```typescript
 * planRules(null, [{ range: '203.0.113.7/32', reasons: [], since: 0, until: null }], 3).ruleset.rules.length // => 1
 * ```
 */
export function planRules(standing: EdgeRuleset | null, exclusions: readonly Exclusion[], allowance: number): EdgePlan {
  const foreign = (standing?.rules ?? []).filter((rule) => !(rule.description ?? '').startsWith(OWN))
  const room = max(0, min(MOST_OWN_RULES, allowance - foreign.length))
  const ipv4 = exclusions
    .map((exclusion) => parseRange(exclusion.range))
    .filter((range) => range?.family === 4)
    .map((range) => range?.text as string)
  const first = foreign.reduce((highest, rule) => max(highest, rule.priority), 999) + 1
  const fits = (count: number): boolean =>
    stringify({ version: 1, rules: [...foreign, ...ownRules(ipv4.slice(0, count), first)] }).length <= MOST_BYTES
  let count = min(ipv4.length, room * PER_LIST * PER_RULE)
  // how: a range is at most 18 characters, so the bound is found from the top in steps of one list, then one entry at a time
  while (count > 0 && !fits(count)) {
    count = max(0, count - (fits(max(0, count - PER_LIST)) ? 1 : PER_LIST))
  }
  return {
    ruleset: freeze({ version: 1, rules: [...foreign, ...ownRules(ipv4.slice(0, count), first)] }),
    ranges: count,
    left: ipv4.length - count,
  }
}

/**
 * The shield's own rules of a ruleset without the ids the platform gave them, for comparison.
 *
 * @param ruleset - A ruleset.
 * @returns The JSON of the shield's rules.
 */
function ownText(ruleset: EdgeRuleset | null): string {
  return stringify(
    (ruleset?.rules ?? [])
      .filter((rule) => (rule.description ?? '').startsWith(OWN))
      .map((rule) => fromEntries(entries(rule).filter(([member]) => member !== 'id')))
  )
}

/**
 * Reads a ruleset the platform answered.
 *
 * @param value - The `edgeRules` member.
 * @returns The ruleset, or `null` for none.
 */
function readRuleset(value: unknown): EdgeRuleset | null {
  const ruleset = value as Partial<Record<keyof EdgeRuleset, unknown>> | null
  return typeof ruleset === 'object' && ruleset !== null && isArray(ruleset.rules) ? (ruleset as EdgeRuleset) : null
}

/** What a push of the edge is built from. */
export interface EdgeOptions {
  /** The endpoint, the environment, the services and the allowance. */
  readonly settings: EdgeSettings
  /** A project token of the services' environment. */
  readonly token: string
  /** The transport. */
  readonly fetch: EdgeFetch
}

/**
 * Builds the error of an answer the shield cannot use.
 *
 * @param reason - What was wrong with it: its status, the platform's own error, or a word of the shield's.
 * @returns The error, whose cause carries the reason as its `code`, as the cause of a transport's fault carries its own.
 */
function unusable(reason: string): Error {
  return createError(`the platform answered ${reason}`, { cause: { code: reason } })
}

/**
 * Says why a call to the platform failed, for the line of a turn.
 *
 * @param error - What the call threw.
 * @returns The code of its cause (the status or the error of an answer, the code of a transport's fault), else the error's name.
 */
function reasonOf(error: Error): string {
  const code = (error.cause as CallCause | undefined)?.code
  return typeof code === 'string' ? code : error.name
}

/**
 * Asks the platform, and writes the allowance its answer states on the line of the turn.
 *
 * @param options - The endpoint, the token with its kind, and the transport.
 * @param query - The GraphQL document, a read or a write.
 * @param variables - Its variables.
 * @param signal - Aborts the call.
 * @param annotate - Writes a name and a value on the line of the turn.
 * @returns The `data` member.
 */
async function ask(
  options: EdgeOptions,
  query: string,
  variables: Readonly<Record<string, unknown>>,
  signal: AbortSignal,
  annotate: (name: string, value: string) => void
): Promise<Record<string, unknown>> {
  const answer = await options.fetch(options.settings.api, {
    method: 'POST',
    // why: the platform reads a project token from this header alone, and refuses one sent as a bearer
    headers: { 'Project-Access-Token': options.token, 'Content-Type': 'application/json' },
    body: stringify({ query, variables }),
    signal,
  })
  for (const [header, name] of ALLOWANCE) {
    const stated = answer.headers.get(header)
    if (stated !== null) {
      annotate(name, stated)
    }
  }
  const text = await answer.text()
  // why: a refusal's body may not be JSON, so the status is told before the body is parsed
  if (answer.status !== 200) {
    throw unusable(`${answer.status}`)
  }
  const body = parse(text) as GraphAnswer
  if (isArray(body.errors) && body.errors.length > 0) {
    const message = (body.errors[0] as GraphError).message
    throw unusable(typeof message === 'string' ? message.slice(0, MOST_REASON) : 'errors')
  }
  if (typeof body.data !== 'object' || body.data === null) {
    throw unusable('no-data')
  }
  return body.data
}

/**
 * Pushes the IPv4 exclusions in force to the edge rules of every service the settings name, writing a service's rules only when the
 * shield's own have changed. A service that fails does not stop the others; the push fails once all were tried, and says on the line
 * of its turn which failed and why, as `failed="gateway:429,forge:ECONNRESET"`: the status of an answer that was not 200, the platform's
 * own error, `no-data`, the code of a transport's fault, else the error's name. The line also carries the allowance the platform's last
 * answer stated, as `rate-policy`, `rate-limit`, `rate-remaining`, `rate-reset` and `retry-after`.
 *
 * @param options - The settings, the token and the transport.
 * @param exclusions - The exclusions in force, newest first.
 * @param signal - Aborts the push.
 * @param annotate - Writes a name and a value on the line of the turn the push runs in; nothing is written when left out.
 * @returns What it did for each service.
 * @throws {Error} After every service was tried, when one failed: the message names each failed service.
 */
export async function pushEdge(
  options: EdgeOptions,
  exclusions: readonly Exclusion[],
  signal: AbortSignal,
  annotate: (name: string, value: string) => void = () => undefined
): Promise<EdgeOutcome[]> {
  const outcomes: EdgeOutcome[] = []
  const failed: (readonly [name: string, reason: string])[] = []
  for (const target of options.settings.targets) {
    try {
      const ids = { serviceId: target.serviceId, environmentId: options.settings.environmentId }
      const data = await ask(options, READ, ids, signal, annotate)
      const instance = data['serviceInstance'] as EdgeInstance | null
      const standing = readRuleset(instance?.edgeConfig?.edgeRules)
      const plan = planRules(standing, exclusions, options.settings.ruleAllowance)
      const same = ownText(standing) === ownText(plan.ruleset)
      if (!same) {
        await ask(options, WRITE, { input: { ...ids, edgeRules: plan.ruleset } }, signal, annotate)
      }
      outcomes.push({ name: target.name, result: same ? 'same' : 'written', ranges: plan.ranges, left: plan.left })
    } catch (error) {
      failed.push([target.name, reasonOf(error as Error)])
    }
  }
  if (failed.length > 0) {
    // why: a failed turn's line carries the error's name and nothing of its message, so the services and their reasons are on the line itself
    annotate('failed', failed.map(([name, reason]) => `${name}:${reason}`).join(','))
    throw createError(`the edge rules of ${failed.map(([name]) => name).join(', ')} could not be written`)
  }
  return outcomes
}
