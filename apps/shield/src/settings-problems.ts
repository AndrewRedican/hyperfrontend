import type { ShieldSettings } from './settings'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { parseRange } from '@hyperfrontend/server/shield'

// note: A caller's name, the rule of a service key's name.
const NAME = /^[a-z0-9][a-z0-9-]{0,31}$/

// note: An environment variable's name.
const VARIABLE = /^[A-Z][A-Z0-9_]{0,63}$/

/**
 * Tells whether text is an `https` URL.
 *
 * @param text - A URL of the settings, the platform's or GitHub's API.
 * @returns `true` for one.
 */
function isHttps(text: string): boolean {
  return text.startsWith('https://') && text.length > 'https://'.length
}

/**
 * Lists what is wrong with the shield's settings: what the types cannot say.
 *
 * @param settings - The structural settings the service was built with.
 * @returns One line per problem, empty when there is none.
 *
 * @example Two callers under one name
 * ```typescript
 * settingsProblems({ ...settings, callers: [statistics, { ...statistics, variable: 'OTHER_KEY' }] })
 * // => ['callers[1].name "statistics" is given twice.']
 * ```
 */
export function settingsProblems(settings: ShieldSettings): string[] {
  const names = settings.callers.map((caller) => caller.name)
  const variables = settings.callers.map((caller) => caller.variable)
  return [
    ...(settings.tenant.length >= 1 && settings.tenant.length <= 64 ? [] : ['tenant must be 1 to 64 characters.']),
    ...(settings.callers.length >= 1 && settings.callers.length <= 32 ? [] : ['callers must hold 1 to 32 callers.']),
    ...settings.callers.flatMap((caller, index) => [
      ...(NAME.test(caller.name) ? [] : [`callers[${index}].name must match ${NAME.source}.`]),
      ...(names.indexOf(caller.name) === index ? [] : [`callers[${index}].name "${caller.name}" is given twice.`]),
      ...(VARIABLE.test(caller.variable) ? [] : [`callers[${index}].variable must match ${VARIABLE.source}.`]),
      ...(variables.indexOf(caller.variable) === index ? [] : [`callers[${index}].variable "${caller.variable}" is given twice.`]),
    ]),
    ...settings.kin.ranges.flatMap((kin, index) => (parseRange(kin.range) === null ? [`kin.ranges[${index}].range does not parse.`] : [])),
    ...(settings.kin.github === null || isHttps(settings.kin.github.api) ? [] : ['kin.github.api must be an https URL.']),
    ...(settings.edge === null
      ? []
      : [
          ...(isHttps(settings.edge.api) ? [] : ['edge.api must be an https URL.']),
          ...(settings.edge.environmentId.length > 0 ? [] : ['edge.environmentId must not be empty.']),
          ...settings.edge.targets.flatMap((target, index) =>
            target.serviceId.length > 0 ? [] : [`edge.targets[${index}].serviceId must not be empty.`]
          ),
          ...(isSafeInteger(settings.edge.ruleAllowance) && settings.edge.ruleAllowance >= 1 && settings.edge.ruleAllowance <= 100
            ? []
            : ['edge.ruleAllowance must be an integer from 1 to 100.']),
          ...(isSafeInteger(settings.edge.callsPerHour) && settings.edge.callsPerHour >= 2 && settings.edge.callsPerHour <= 100000
            ? []
            : ['edge.callsPerHour must be an integer from 2 to 100000.']),
        ]),
  ]
}
