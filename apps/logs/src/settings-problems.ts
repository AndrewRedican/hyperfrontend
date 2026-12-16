import type { LogsSettings } from './settings'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

// note: A caller's name, the rule of a service key's name.
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

// note: An environment variable's name.
const VARIABLE = /^[A-Z][A-Z0-9_]{0,63}$/

/**
 * Tells whether a number is a whole one between two bounds, both included.
 *
 * @param value - The number the settings give.
 * @param least - The least it may be.
 * @param most - The most it may be.
 * @returns `true` for one.
 */
function isWithin(value: number, least: number, most: number): boolean {
  return isSafeInteger(value) && value >= least && value <= most
}

/**
 * Lists what is wrong with the log service's settings: what the types cannot say.
 *
 * @param settings - The structural settings the service was built with.
 * @returns One line per problem, empty when there is none.
 *
 * @example Two writers under one name
 * ```typescript
 * settingsProblems({ ...settings, callers: [statistics, { ...statistics, variable: 'OTHER_KEY' }] })
 * // => ['callers[1].name "statistics" is given twice.']
 * ```
 */
export function settingsProblems(settings: LogsSettings): string[] {
  const names = settings.callers.map((caller) => caller.name)
  const variables = settings.callers.map((caller) => caller.variable)
  return [
    ...(settings.tenant.length >= 1 && settings.tenant.length <= 64 ? [] : ['tenant must be 1 to 64 characters.']),
    ...(settings.callers.length <= 32 ? [] : ['callers must hold at most 32 callers.']),
    ...(settings.callers.some((caller) => caller.role === 'writer') ? [] : ['callers must hold a writer.']),
    ...settings.callers.flatMap((caller, index) => [
      ...(NAME.test(caller.name) ? [] : [`callers[${index}].name must match ${NAME.source}.`]),
      ...(names.indexOf(caller.name) === index ? [] : [`callers[${index}].name "${caller.name}" is given twice.`]),
      ...(VARIABLE.test(caller.variable) ? [] : [`callers[${index}].variable must match ${VARIABLE.source}.`]),
      ...(variables.indexOf(caller.variable) === index ? [] : [`callers[${index}].variable "${caller.variable}" is given twice.`]),
    ]),
    ...(isWithin(settings.retention.days, 1, 366) ? [] : ['retention.days must be an integer from 1 to 366.']),
    ...(isWithin(settings.retention.lines, 1000, 10000000) ? [] : ['retention.lines must be an integer from 1000 to 10000000.']),
  ]
}
