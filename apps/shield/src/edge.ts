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

/** The kind of platform token: a project token reaches one environment of one project, an account token every project of the account. */
export type EdgeTokenKind = 'project' | 'account'

/** The platform token the edge rules are written with, and its kind, which decides the header it is sent in. */
export interface EdgeCredential {
  /** The kind of token. */
  readonly kind: EdgeTokenKind
  /** The token. */
  readonly token: string
}

/** What a push of the edge is built from. */
export interface EdgeOptions {
  /** The endpoint, the environment, the services and the allowance. */
  readonly settings: EdgeSettings
  /** The platform token and its kind. */
  readonly credential: EdgeCredential
  /** The transport. */
  readonly fetch: EdgeFetch
}

/**
 * Chooses the token the edge rules are written with: the project token when it is set, else the account token. Both may be set while one
 * replaces the other, so the swap is made in the service's variables alone: the project token set, the account token deleted once the
 * project token has written.
 *
 * @param project - The project token, or `null` when none is set.
 * @param account - The account token, or `null` when none is set.
 * @returns The token with its kind, or `null` when neither is set and no rules are written.
 *
 * @example Preferring the narrower token while both are set
 * ```typescript
 * edgeCredential('a-project-token', 'an-account-token') // => { kind: 'project', token: 'a-project-token' }
 * edgeCredential(null, null) // => null
 * ```
 */
export function edgeCredential(project: string | null, account: string | null): EdgeCredential | null {
  if (project !== null) return freeze({ kind: 'project', token: project })
  return account === null ? null : freeze({ kind: 'account', token: account })
}

/**
 * The header a token is sent in: the platform reads a project token only from `Project-Access-Token` and an account token only from
 * `Authorization`, and refuses either under the other's header.
 *
 * @param credential - The token and its kind.
 * @returns The header, by name.
 */
function tokenHeader(credential: EdgeCredential): Record<string, string> {
  return credential.kind === 'project' ? { 'Project-Access-Token': credential.token } : { Authorization: `Bearer ${credential.token}` }
}

/**
 * Asks the platform.
 *
 * @param options - The endpoint, the token with its kind, and the transport.
 * @param query - The GraphQL document, a read or a write.
 * @param variables - Its variables.
 * @param signal - Aborts the call.
 * @returns The `data` member.
 */
async function ask(
  options: EdgeOptions,
  query: string,
  variables: Readonly<Record<string, unknown>>,
  signal: AbortSignal
): Promise<Record<string, unknown>> {
  const answer = await options.fetch(options.settings.api, {
    method: 'POST',
    headers: { ...tokenHeader(options.credential), 'Content-Type': 'application/json' },
    body: stringify({ query, variables }),
    signal,
  })
  const body = parse(await answer.text()) as GraphAnswer
  if (answer.status !== 200 || (isArray(body.errors) && body.errors.length > 0) || typeof body.data !== 'object' || body.data === null) {
    throw createError(`the platform answered ${answer.status}${isArray(body.errors) ? ` with ${body.errors.length} errors` : ''}`)
  }
  return body.data
}

/**
 * Pushes the IPv4 exclusions in force to the edge rules of every service the settings name, writing a service's rules only when the
 * shield's own have changed. A service that fails does not stop the others; the push fails once all were tried.
 *
 * @param options - The settings, the token and the transport.
 * @param exclusions - The exclusions in force, newest first.
 * @param signal - Aborts the push.
 * @returns What it did for each service.
 * @throws {Error} After every service was tried, when one failed: the message names each failed service.
 */
export async function pushEdge(options: EdgeOptions, exclusions: readonly Exclusion[], signal: AbortSignal): Promise<EdgeOutcome[]> {
  const outcomes: EdgeOutcome[] = []
  const failed: string[] = []
  for (const target of options.settings.targets) {
    try {
      const ids = { serviceId: target.serviceId, environmentId: options.settings.environmentId }
      const data = await ask(options, READ, ids, signal)
      const instance = data['serviceInstance'] as EdgeInstance | null
      const standing = readRuleset(instance?.edgeConfig?.edgeRules)
      const plan = planRules(standing, exclusions, options.settings.ruleAllowance)
      const same = ownText(standing) === ownText(plan.ruleset)
      if (!same) {
        await ask(options, WRITE, { input: { ...ids, edgeRules: plan.ruleset } }, signal)
      }
      outcomes.push({ name: target.name, result: same ? 'same' : 'written', ranges: plan.ranges, left: plan.left })
    } catch {
      failed.push(target.name)
    }
  }
  if (failed.length > 0) {
    throw createError(`the edge rules of ${failed.join(', ')} could not be written`)
  }
  return outcomes
}
