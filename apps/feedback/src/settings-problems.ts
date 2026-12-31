import type { BudgetSettings, FeedbackSettings } from './settings'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { isPath } from './contract/surface'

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
function isWithin(value: number | undefined, least: number, most: number): boolean {
  return isSafeInteger(value) && (value as number) >= least && (value as number) <= most
}

/**
 * Lists what is wrong with one count of the settings.
 *
 * @param name - Where the count is in the settings.
 * @param budget - The count.
 * @returns One line per problem.
 */
function budgetProblems(name: string, budget: BudgetSettings): string[] {
  return [
    ...(isWithin(budget.limit, 1, 1000000) ? [] : [`limits.${name}.limit must be an integer from 1 to 1000000.`]),
    ...(isWithin(budget.perMs, 1000, 86400000) ? [] : [`limits.${name}.perMs must be an integer from 1000 to 86400000.`]),
    ...(budget.burst === undefined || isWithin(budget.burst, 1, 1000000)
      ? []
      : [`limits.${name}.burst must be an integer from 1 to 1000000.`]),
  ]
}

/**
 * Lists what is wrong with the feedback service's settings: what the types cannot say.
 *
 * @param settings - The structural settings the service was built with.
 * @returns One line per problem, empty when there is none.
 *
 * @example A contact kept longer than its report
 * ```typescript
 * settingsProblems({ ...settings, retention: { ratingsDays: 730, reportsDays: 30, contactDays: 90 } })
 * // => ['retention.contactDays must be at most retention.reportsDays.']
 * ```
 */
export function settingsProblems(settings: FeedbackSettings): string[] {
  const { retention, capacity, limits } = settings
  return [
    ...(settings.tenant.length >= 1 && settings.tenant.length <= 64 ? [] : ['tenant must be 1 to 64 characters.']),
    ...(VARIABLE.test(settings.operatorVariable) ? [] : [`operatorVariable must match ${VARIABLE.source}.`]),
    ...(settings.surfaces.length >= 1 && settings.surfaces.length <= 64 ? [] : ['surfaces must hold 1 to 64 sections.']),
    ...settings.surfaces.flatMap((section, index) =>
      section === '/' || isPath(section) ? [] : [`surfaces[${index}] must be "/" or a path such as "/docs".`]
    ),
    ...(isWithin(retention.ratingsDays, 1, 3660) ? [] : ['retention.ratingsDays must be an integer from 1 to 3660.']),
    ...(isWithin(retention.reportsDays, 1, 3660) ? [] : ['retention.reportsDays must be an integer from 1 to 3660.']),
    ...(isWithin(retention.contactDays, 1, 3660) ? [] : ['retention.contactDays must be an integer from 1 to 3660.']),
    ...(retention.contactDays <= retention.reportsDays ? [] : ['retention.contactDays must be at most retention.reportsDays.']),
    ...(isWithin(capacity.ratings, 1, 1000000) ? [] : ['capacity.ratings must be an integer from 1 to 1000000.']),
    ...(isWithin(capacity.reports, 1, 100000) ? [] : ['capacity.reports must be an integer from 1 to 100000.']),
    ...keys(limits).flatMap((name) => budgetProblems(name, limits[name])),
  ]
}
