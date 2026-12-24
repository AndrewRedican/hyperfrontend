import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { max, min, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isIntegerBetween, refuseOptions, unknownOptionProblems } from './option-checks'

/** How work that failed is tried again. One vocabulary for a job and for a scheduled turn. A member that is none of these fields is refused wherever a policy is checked. */
export interface RetryPolicy {
  /** How many times the work may run in all, the first included: an integer from 1 to 100. 1 never retries. */
  readonly attempts: number
  /** The wait after the first failure, in milliseconds: an integer from 1 to 86400000; 1000 when omitted. */
  readonly baseMs?: number
  /** What the wait is multiplied by after each further failure: a number from 1 to 10; 2 when omitted. */
  readonly factor?: number
  /** The longest wait before jitter: an integer from `baseMs` to 86400000; 300000 when omitted, or `baseMs` when that is larger. */
  readonly capMs?: number
  /** The share of a wait that chance may remove: a number from 0 to 1; 0.5 when omitted. 0 is exact, 1 is anywhere down to nothing. */
  readonly jitter?: number
}

/** A policy with every field present. Frozen. */
export type ResolvedRetryPolicy = Readonly<Required<RetryPolicy>>

// note: The longest wait a policy may name, one day, which is also the longest first wait.
const LONGEST_WAIT_MS = 86400000

// note: The cap of a policy that names none, unless its first wait is already longer.
const DEFAULT_CAP_MS = 300000

// note: The one line a value that is no policy at all is refused with.
const NOT_A_POLICY = 'The policy must be an object.'

// note: Every field a policy has.
const FIELDS: readonly string[] = /*#__PURE__*/ freeze(['attempts', 'baseMs', 'factor', 'capMs', 'jitter'])

/**
 * Tells whether a value is a number inside a range, whole or not.
 *
 * @param value - What a field was given as.
 * @param lowest - The smallest number accepted.
 * @param highest - The largest number accepted.
 * @returns `true` for a number from `lowest` to `highest`, both included; `NaN` is in no range.
 */
function isNumberBetween(value: unknown, lowest: number, highest: number): boolean {
  return typeof value === 'number' && value >= lowest && value <= highest
}

/**
 * Reads each field of a policy once and fills in what it omits, judging nothing.
 *
 * @param policy - The policy as given.
 * @returns Every field, given or defaulted; a cap that was omitted is 300000, or the first wait when that is a valid wait above it.
 */
function fill(policy: RetryPolicy): Required<RetryPolicy> {
  const { attempts, baseMs = 1000, factor = 2, capMs, jitter = 0.5 } = policy
  // why: an omitted cap must never be the field at fault, so it only follows a first wait that is itself in range
  const cap = capMs === undefined ? (isIntegerBetween(baseMs, DEFAULT_CAP_MS, LONGEST_WAIT_MS) ? baseMs : DEFAULT_CAP_MS) : capMs
  return { attempts, baseMs, factor, capMs: cap, jitter }
}

/**
 * Lists what is wrong with a policy whose omitted fields were filled in.
 *
 * @param filled - Every field of the policy, given or defaulted.
 * @returns One sentence per field outside its range, in the order of the fields.
 */
function problemsOf(filled: Required<RetryPolicy>): readonly string[] {
  const { attempts, baseMs, factor, capMs, jitter } = filled
  const problems: string[] = []
  if (!isIntegerBetween(attempts, 1, 100)) {
    problems.push('"attempts" must be an integer between 1 and 100.')
  }
  const baseInRange = isIntegerBetween(baseMs, 1, LONGEST_WAIT_MS)
  if (!baseInRange) {
    problems.push(`"baseMs" must be an integer between 1 and ${LONGEST_WAIT_MS}.`)
  }
  if (!isNumberBetween(factor, 1, 10)) {
    problems.push('"factor" must be a number between 1 and 10.')
  }
  // why: a cap is judged against the first wait only when that wait is itself valid, so one wrong field is one line
  if (!isIntegerBetween(capMs, baseInRange ? baseMs : 1, LONGEST_WAIT_MS)) {
    problems.push(`"capMs" must be an integer between "baseMs" and ${LONGEST_WAIT_MS}.`)
  }
  if (!isNumberBetween(jitter, 0, 1)) {
    problems.push('"jitter" must be a number between 0 and 1.')
  }
  return problems
}

/**
 * Lists what is wrong with a retry policy, without throwing: the sentences `resolveRetryPolicy` puts in its error, one per field outside its range and one per member that is no field.
 * It is how an options check that holds a policy among other options reports the policy's problems on lines of its own.
 *
 * @param policy - The value offered as a policy, which no compiler need have seen.
 * @returns The problems in the order of the fields, then the members that are no field, none of which holds a value that was given; an empty list for a policy that resolves.
 *
 * @example Reporting a policy's problems beside those of other options
 * ```typescript
 * retryPolicyProblems({ attempts: 0, jitter: 2 })
 * // => ['"attempts" must be an integer between 1 and 100.', '"jitter" must be a number between 0 and 1.']
 * retryPolicyProblems({ attempts: 3 }) // => []
 * retryPolicyProblems({ attempts: 3, baseMS: 500 }) // => ['"baseMS" is not an option.']
 * retryPolicyProblems(null) // => ['The policy must be an object.']
 * retryPolicyProblems([3]) // => ['The policy must be an object.']
 * ```
 */
export function retryPolicyProblems(policy: unknown): readonly string[] {
  return typeof policy === 'object' && policy !== null && !isArray(policy)
    ? [...problemsOf(fill(policy as RetryPolicy)), ...unknownOptionProblems(policy as Record<string, unknown>, FIELDS)]
    : [NOT_A_POLICY]
}

/**
 * Checks a policy and fills in what it omits. A member that is no field is refused by its name, so a mistyped field never takes its default in silence.
 *
 * @param policy - The policy as a service wrote it.
 * @returns The policy with every field present, frozen.
 * @throws {TypeError} One error whose message is `Invalid resolveRetryPolicy options:` followed by one line per problem, in the order of the fields, a member that is no field last. No line holds an offending value.
 *
 * @example Reading the defaults of a policy that names its attempts alone
 * ```typescript
 * import { resolveRetryPolicy } from '@hyperfrontend/server'
 *
 * resolveRetryPolicy({ attempts: 5 })
 * // => { attempts: 5, baseMs: 1000, factor: 2, capMs: 300000, jitter: 0.5 }
 * ```
 *
 * @example Every problem arrives in one error
 * ```typescript
 * import { resolveRetryPolicy } from '@hyperfrontend/server'
 *
 * resolveRetryPolicy({ attempts: 0, jitter: 2 })
 * // throws TypeError: Invalid resolveRetryPolicy options:
 * //   - "attempts" must be an integer between 1 and 100.
 * //   - "jitter" must be a number between 0 and 1.
 * ```
 */
export function resolveRetryPolicy(policy: RetryPolicy): ResolvedRetryPolicy {
  refuseOptions('resolveRetryPolicy', retryPolicyProblems(policy))
  return freeze(fill(policy))
}

/**
 * Computes the wait after the failure of one attempt, in whole milliseconds, from 1 to the policy's `capMs`:
 * `max(1, round(min(capMs, baseMs * factor ** (attempt - 1)) * (1 - jitter * random())))`.
 * It never returns anything but a whole number in that range, whatever the attempt and the random source are.
 *
 * @param policy - A policy `resolveRetryPolicy` returned.
 * @param attempt - The number of the attempt that failed, from 1; anything that is not a positive integer counts as 1.
 * @param random - Called once, for a number from 0 up to 1; an answer outside that range, or one that is not a number, counts as 0.
 * @returns The wait before the next attempt.
 *
 * @example The waits of a policy without jitter
 * ```typescript
 * import { resolveRetryPolicy, retryDelayMs } from '@hyperfrontend/server'
 *
 * const policy = resolveRetryPolicy({ attempts: 8, baseMs: 5000, capMs: 60000, jitter: 0 })
 * retryDelayMs(policy, 1, Math.random) // => 5000
 * retryDelayMs(policy, 2, Math.random) // => 10000
 * retryDelayMs(policy, 7, Math.random) // => 60000
 * ```
 *
 * @example Jitter removes up to its share of a wait
 * ```typescript
 * import { resolveRetryPolicy, retryDelayMs } from '@hyperfrontend/server'
 *
 * retryDelayMs(resolveRetryPolicy({ attempts: 3 }), 1, () => 0.5) // => 750
 * ```
 */
export function retryDelayMs(policy: ResolvedRetryPolicy, attempt: number, random: () => number): number {
  const drawn = random()
  // why: a wait that is not a whole number in range would make a job that is never due, so a wrong attempt or draw is replaced and never passed on
  const share = isNumberBetween(drawn, 0, 1) && drawn < 1 ? drawn : 0
  const failures = isInteger(attempt) && attempt >= 1 ? attempt - 1 : 0
  return max(1, round(min(policy.capMs, policy.baseMs * policy.factor ** failures) * (1 - policy.jitter * share)))
}
