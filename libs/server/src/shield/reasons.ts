import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isIntegerBetween } from '../service/option-checks'

/** What a reason is given for: excluding an address, allowing one, lifting an exclusion, or a decision that excluded nothing. */
export type ReasonKind = 'exclude' | 'allow' | 'lift' | 'ignore'

/**
 * How sure an exclusion's reason is that the traffic is hostile: `definite` when no client of the operator's own could ever send it,
 * `dubious` when the traffic might be the operator's own.
 */
export type ReasonCertainty = 'definite' | 'dubious'

/** One reason, under its stable code. */
export interface ExclusionReason {
  /** The stable code: lowercase dotted words, `scan.wordpress`. Codes are never renamed or reused, so a stored entry is always read the same way. */
  readonly code: string
  /** What the reason is given for. */
  readonly kind: ReasonKind
  /** The reason as the fragment of a sentence that begins with what the client did, `Asked for a WordPress path`. */
  readonly title: string
  /** One or two sentences on why the reason excludes, allows, lifts or ignores. */
  readonly description: string
  /** For an exclusion, how sure the reason is; `null` for every other kind. */
  readonly certainty: ReasonCertainty | null
  /** For an exclusion, how long a window lasts when it gets one, in milliseconds; `null` for every other kind. */
  readonly windowMs: number | null
  /** For an exclusion that one offence is not enough for, how many offences within how long it takes; `null` when the first one excludes. */
  readonly after: RepeatThreshold | null
}

/** How many offences of one reason, from one client, within how long, it takes before the reason excludes. */
export interface RepeatThreshold {
  /** How many offences: an integer from 2 to 10000. */
  readonly count: number
  /** Within how long, in milliseconds: an integer from 1000 to 86400000. */
  readonly withinMs: number
}

/** The reasons a service knows, by code. */
export interface ReasonCatalog {
  /** Every reason, in the order given. */
  readonly reasons: readonly ExclusionReason[]
  /**
   * Finds a reason.
   *
   * @param code - The stable code an entry or an offence carries.
   * @returns The reason, or `undefined` for a code the catalog does not hold.
   */
  find(code: string): ExclusionReason | undefined
}

// note: One word of a code: lowercase letters, digits and `-`, the first no `-`.
const WORD = /^[a-z0-9][a-z0-9-]{0,31}$/

// note: One hour, one day, seven days and thirty days, in milliseconds.
const HOUR_MS = 3600000
const DAY_MS = 86400000
const WEEK_MS = 604800000

/** The longest window an exclusion that is not indefinite may reach, however often it is repeated: thirty days, in milliseconds. */
export const LONGEST_WINDOW_MS = 2592000000

/**
 * Builds the reason of an exclusion.
 *
 * @param code - The stable code, `scan.wordpress`.
 * @param certainty - How sure the reason is.
 * @param windowMs - The window it gets when it gets one.
 * @param title - The fragment that begins with what the client did.
 * @param description - Why it excludes.
 * @returns The reason.
 */
function exclusion(code: string, certainty: ReasonCertainty, windowMs: number, title: string, description: string): ExclusionReason {
  return { code, kind: 'exclude', title, description, certainty, windowMs, after: null }
}

/**
 * Builds a reason of any other kind.
 *
 * @param code - The stable code, `allow.ci`.
 * @param kind - What it is given for.
 * @param title - The fragment that begins with what happened.
 * @param description - Why.
 * @returns The reason.
 */
function other(code: string, kind: Exclude<ReasonKind, 'exclude'>, title: string, description: string): ExclusionReason {
  return { code, kind, title, description, certainty: null, windowMs: null, after: null }
}

/**
 * The built-in reasons. A scanner's request for something the deployment never serves is `definite`; a request the operator's own
 * tools could make by mistake, and going past a rate limit, are `dubious`.
 */
export const KNOWN_REASONS: readonly ExclusionReason[] = /*#__PURE__*/ freeze(
  /*#__PURE__*/ [
    exclusion('scan.wordpress', 'definite', DAY_MS, 'Asked for a WordPress path', 'No service here runs WordPress.'),
    exclusion('scan.php', 'definite', DAY_MS, 'Asked for a PHP script', 'No service here runs PHP.'),
    exclusion(
      'scan.dotfile',
      'definite',
      DAY_MS,
      'Asked for a hidden configuration or secret file',
      'A service here never serves a file whose name starts with a dot, such as `.env`, `.aws` or `.npmrc`.'
    ),
    exclusion(
      'scan.vcs',
      'definite',
      DAY_MS,
      'Asked for version-control metadata',
      'No service here serves a `.git`, `.svn`, `.hg` or `.bzr` directory.'
    ),
    exclusion(
      'scan.dev-server',
      'definite',
      DAY_MS,
      "Asked for a development server's internals",
      'Paths such as `/@fs/` and `/@id/` exist only on a development server, which nothing here deploys.'
    ),
    exclusion(
      'scan.admin-console',
      'definite',
      DAY_MS,
      'Asked for a third-party administration console',
      'Consoles such as phpMyAdmin, Adminer, server-status and actuator, and router administration pages, are not part of any service here.'
    ),
    exclusion(
      'scan.backup-file',
      'definite',
      DAY_MS,
      'Asked for a database dump or an editor backup',
      'A service here never serves `.sql`, `.bak`, `.swp` or `.orig` files.'
    ),
    exclusion(
      'scan.probe-marker',
      'definite',
      DAY_MS,
      "Sent a scanner's marker path",
      'The path is one a known scanner sends to fingerprint a host.'
    ),
    exclusion(
      'scan.config-file',
      'dubious',
      WEEK_MS,
      'Asked for a configuration file by a generic name',
      'Names such as `config.json` and `credentials.json` are what scanners try, but a tool of ours could ask for one by mistake.'
    ),
    {
      ...exclusion(
        'rate.exceeded',
        'dubious',
        HOUR_MS,
        'Kept going past a rate limit',
        'Sixty refused requests within ten minutes: a client that ignores Retry-After. A busy reader or our own pipeline could do it, so it never excludes for long.'
      ),
      after: { count: 60, withinMs: 600000 },
    },
    exclusion('manual.abuse', 'definite', 30 * DAY_MS, 'Was excluded by the operator for abuse', 'The operator saw abuse in the logs.'),
    exclusion(
      'manual.review',
      'dubious',
      WEEK_MS,
      'Was excluded by the operator while a pattern is looked into',
      'The operator is not yet sure.'
    ),
    other('allow.ci', 'allow', 'Is our continuous integration', 'Our pipeline must always reach the services.'),
    other('allow.operator', 'allow', "Is the operator's own network", 'The operator must always reach the services.'),
    other('allow.partner', 'allow', 'Is a known client', 'A client that must never be cut off.'),
    other('lift.mistake', 'lift', 'Was lifted as a mistake', 'The exclusion was wrong.'),
    other('lift.resolved', 'lift', 'Was lifted as resolved', 'The reason no longer holds.'),
    other('lift.expired', 'lift', 'Expired at the end of its window', 'The shield lifts an exclusion whose window has passed.'),
    other(
      'ignored.infrastructure',
      'ignore',
      'Was not excluded: a non-public address',
      'An address no client on the internet can hold stands for infrastructure.'
    ),
    other('ignored.allowed', 'ignore', 'Was not excluded: an allowance covers it', 'An allowed address is never excluded automatically.'),
  ].map((reason) => freeze({ ...reason, after: reason.after === null ? null : freeze({ ...reason.after }) }))
)

/**
 * Tells whether text is a code: two to four lowercase dotted words, the first starting with a letter.
 *
 * @param text - The code as a reason gives it.
 * @returns `true` for a code.
 */
function isCode(text: string): boolean {
  const words = text.split('.')
  return words.length >= 2 && words.length <= 4 && words.every((word) => WORD.test(word)) && /^[a-z]/.test(text)
}

/**
 * Lists what is wrong with one reason.
 *
 * @param reason - The reason as given.
 * @param index - Where it stands in the list.
 * @returns One line per problem.
 */
function reasonProblems(reason: ExclusionReason, index: number): string[] {
  const at = `reasons[${index}]`
  const excludes = reason.kind === 'exclude'
  return [
    ...(typeof reason.code === 'string' && isCode(reason.code) ? [] : [`"${at}.code" must be two to four lowercase dotted words.`]),
    ...(['exclude', 'allow', 'lift', 'ignore'].includes(reason.kind) ? [] : [`"${at}.kind" must be exclude, allow, lift or ignore.`]),
    ...(typeof reason.title === 'string' && reason.title.length >= 1 && reason.title.length <= 120
      ? []
      : [`"${at}.title" must be 1 to 120 characters.`]),
    ...(typeof reason.description === 'string' && reason.description.length <= 400
      ? []
      : [`"${at}.description" must be at most 400 characters.`]),
    ...(excludes
      ? reason.certainty === 'definite' || reason.certainty === 'dubious'
        ? []
        : [`"${at}.certainty" must be definite or dubious.`]
      : reason.certainty === null
        ? []
        : [`"${at}.certainty" must be null.`]),
    ...(reason.after === null ||
    (excludes &&
      typeof reason.after === 'object' &&
      isIntegerBetween(reason.after.count, 2, 10000) &&
      isIntegerBetween(reason.after.withinMs, 1000, 86400000))
      ? []
      : [`"${at}.after" must be null, or for an exclusion a count from 2 to 10000 within 1000 to 86400000 milliseconds.`]),
    ...(excludes
      ? isIntegerBetween(reason.windowMs, 1000, LONGEST_WINDOW_MS)
        ? []
        : [`"${at}.windowMs" must be an integer between 1000 and ${LONGEST_WINDOW_MS}.`]
      : reason.windowMs === null
        ? []
        : [`"${at}.windowMs" must be null.`]),
  ]
}

/**
 * Builds a catalog from the built-in reasons and a service's own. A service may add codes, never redefine one: a stored entry must read the
 * same in every service.
 *
 * @param own - The service's own reasons; none when omitted.
 * @returns The frozen catalog.
 * @throws {TypeError} `Invalid reasons:` and one line per malformed reason and per code given twice.
 *
 * @example A service adding a reason of its own
 * ```typescript
 * const catalog = defineReasons([
 *   { code: 'scan.forge-probe', kind: 'exclude', title: 'Probed a repository path', description: 'No repository is served there.', certainty: 'definite', windowMs: 86400000, after: null },
 * ])
 * catalog.find('scan.forge-probe')?.certainty // => 'definite'
 * catalog.find('scan.wordpress')?.title // => 'Asked for a WordPress path'
 * ```
 */
export function defineReasons(own?: readonly ExclusionReason[]): ReasonCatalog {
  const given = own ?? []
  if (!isArray(given)) {
    throw createTypeError('Invalid reasons:\n  - "reasons" must be an array.')
  }
  const all = [...KNOWN_REASONS, ...given]
  const byCode = createMap<string, ExclusionReason>()
  const problems = given.flatMap((reason, index) => reasonProblems(reason, index))
  all.forEach((reason) => {
    if (byCode.has(reason.code)) {
      problems.push(`"${reason.code}" is defined twice.`)
    }
    byCode.set(reason.code, freeze({ ...reason, after: reason.after === null ? null : freeze({ ...reason.after }) }))
  })
  if (problems.length > 0) {
    throw createTypeError(['Invalid reasons:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
  }
  return freeze({ reasons: freeze([...byCode.values()]), find: (code: string) => byCode.get(code) })
}

/** An exclusion as it stands, which the policy extends. */
export interface StandingExclusion {
  /** When it began, in milliseconds since the epoch. */
  readonly since: number
  /** When it ends, in milliseconds since the epoch, or `null` for never. */
  readonly until: number | null
}

/**
 * Decides when an exclusion ends, by the policy every shield applies:
 *
 * 1. A definite reason against an address that is not kin, one that no range of the operator's own holds, excludes indefinitely.
 * 2. Anything else gets the reason's window. A repeat while an earlier window is open doubles that window instead, up to thirty days.
 * 3. An exclusion never becomes shorter than it stands, and never indefinite unless rule 1 says so.
 *
 * @param reason - The reason of the new offence; an exclusion's.
 * @param kin - Whether the address may be the operator's own: a range the operator runs, or one its own traffic may come from, holds it.
 * @param standing - The exclusion the address has now, or `null` for none.
 * @param now - The time of the offence, in milliseconds since the epoch.
 * @returns When the exclusion ends, or `null` for never.
 *
 * @example The policy at work
 * ```typescript
 * const wordpress = catalog.find('scan.wordpress')
 * exclusionUntil(wordpress, false, null, now) // => null: indefinite
 * exclusionUntil(wordpress, true, null, now) // => now + one day: the address may be the operator's own
 * exclusionUntil(catalog.find('rate.exceeded'), false, { since: now - 600000, until: now + 3000000 }, now) // => now + two hours: a repeat doubles the window
 * ```
 */
export function exclusionUntil(reason: ExclusionReason, kin: boolean, standing: StandingExclusion | null, now: number): number | null {
  if (standing !== null && standing.until === null) {
    return null
  }
  if (reason.certainty === 'definite' && !kin) {
    return null
  }
  const window = reason.windowMs ?? 0
  const open = standing !== null && standing.until !== null && standing.until > now
  const length = open ? min(max(window, 2 * ((standing.until as number) - standing.since)), LONGEST_WINDOW_MS) : window
  return open ? max(standing.until as number, now + length) : now + length
}
