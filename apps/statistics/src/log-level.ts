import type { LogLevel } from '@hyperfrontend/logging'
import type { TurnEvent } from '@hyperfrontend/server'
import type { Reader } from '@hyperfrontend/server/environment'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createLogLevelConfig, isValidLogLevel } from '@hyperfrontend/logging'

/**
 * Reads how much the service writes of its own, as a level of the logging package.
 *
 * @returns A frozen reader that yields the level
 *
 * @example Reading a level from the environment
 * ```typescript
 * asLogLevel().read('info') // => 'info'
 * asLogLevel().read('verbose') // => undefined
 * ```
 */
export function asLogLevel(): Reader<LogLevel> {
  return freeze({
    expected: 'one of none, error, warn, log, info and debug',
    secret: false,
    read: (raw: string): LogLevel | undefined => (isValidLogLevel(raw) ? raw : undefined),
  })
}

/**
 * The level a collection's line is written at.
 *
 * @param event - The turn's event
 * @returns `error` for a collection that failed or ran out of time, `info` for one that found nothing new, and `log` for every other
 */
function lineLevel(event: TurnEvent): LogLevel {
  if (event.outcome === 'failed' || event.outcome === 'timed-out') return 'error'
  return event.outcome === 'completed' && event.annotations['result'] === 'unchanged' ? 'info' : 'log'
}

/**
 * Tells whether a collection's line is written at the level the service runs at.
 *
 * A line has a level of its own: `error` for a collection that failed or ran
 * out of time, `info` for one that completed and found nothing new, and `log`
 * for every other. It is written when the configured level is at or above
 * that, in the order `none`, `error`, `warn`, `log`, `info`, `debug`.
 *
 * @param event - The event of the turn that collected
 * @param level - The level the environment set
 * @returns `true` when the line is to be written
 *
 * @example Keeping the hourly turn that found nothing new out of the default output
 * ```typescript
 * startSchedule(options, { report: (event) => void ((event.type !== 'turn' || worthALine(event, 'log')) && context.report(event)) })
 * // written at 'log': outcome=completed result=collected, outcome=failed, outcome=timed-out, outcome=stopped
 * // written from 'info': outcome=completed result=unchanged
 * ```
 */
export function worthALine(event: TurnEvent, level: LogLevel): boolean {
  return createLogLevelConfig(level).shouldLog(lineLevel(event))
}
