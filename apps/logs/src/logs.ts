import type { FailureEvent, RunContext, ServiceDefinition, TurnEvent } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import type { Identified } from '@hyperfrontend/server/identity'
import type { LineStore } from '@hyperfrontend/server/store'
import type { LogsEnvironment } from './environment'
import type { LogsSettings } from './settings'
import { randomBytes } from 'node:crypto'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { defineService, health, readiness, router, startSchedule, startService } from '@hyperfrontend/server'
import { defineEnvironment } from '@hyperfrontend/server/environment'
import { credentialKey, requireIdentity, serviceKey } from '@hyperfrontend/server/identity'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'
import { environmentShape } from './environment'
import { operatorRoutes } from './routes/operator'
import { writerRoutes } from './routes/writers'
import { settingsProblems } from './settings-problems'
import { trimTurn } from './state/trim'

/** The store the service keeps the lines in, and how it is closed. */
export interface LogsStores {
  /** The lines of every writer. */
  readonly lines: LineStore
  /** Closes the store, after the listener and the schedule have closed. */
  close(): Promise<void>
}

/** What the log service takes from the process it runs in, so a spec can stand in for each. */
export interface LogsDeps {
  /** The structural settings. */
  readonly settings: LogsSettings
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** Opens the store in the directory the environment names, handed the runner's report function. */
  readonly openStores: (directory: string, report: RunContext['report']) => LogsStores
}

// note: How often what is past its age or its writer's share is removed, and how long one removal may take.
const TRIM_EVERY_MS = 300000
const TRIM_TURN_MS = 60000

// note: How many calls one writer may make a minute, each of up to 500 lines: two a second, where the kernel's shipper waits a second to fill one.
const MINUTE_MS = 60000
const CALLS_PER_MINUTE = 120

// note: The source the readiness probe asks the store for: a name of the service's own, under which nothing is held.
const READY_PROBE = 'ready'

/**
 * Makes a key nobody holds: random, never written down, gone with the process.
 *
 * @returns The key, behind `reveal` as the environment's are.
 */
function unheldKey(): Secret {
  const key = randomBytes(48).toString('base64url')
  return freeze({ reveal: () => key })
}

/**
 * Leaves out of the log a turn that completed: the trim runs every few minutes and says nothing when it did its work.
 *
 * @param report - The runner's report, which writes each event as a line.
 * @returns The report the schedule is given.
 */
function quietTurns(report: RunContext['report']): (event: TurnEvent | FailureEvent) => void {
  return (event) => {
    if (event.type !== 'turn' || event.outcome !== 'completed') {
      report(event)
    }
  }
}

/**
 * Define the log service: the lines of every service in one place, for a bounded time. A writer sends its lines in batches, each kept under
 * the name of the key the batch came with; the operator reads them back by time, service and text through the command that runs beside the
 * service. A schedule removes what is past its age and, in a flood, what is past its writer's share. It listens on the private network only,
 * nothing depends on it, and it keeps its own lines to its own standard output.
 *
 * @param deps - See {@link LogsDeps}
 * @returns The service as the runner runs it
 * @throws {TypeError} At start, `Invalid logs settings:` with one line per problem of the settings.
 *
 * @example
 * ```typescript
 * void runService(defineLogs({ settings: config.immutable, now: dateNow, openStores }))
 * ```
 */
export function defineLogs(deps: LogsDeps): ServiceDefinition<LogsEnvironment> {
  const { settings, now } = deps
  return defineService({
    environment: defineEnvironment(environmentShape(settings)),
    // why: a built service refuses to boot unless the section it runs with is the one it was built with, so the section of the configuration is handed over whole
    immutable: settings,
    start: async (values, context) => {
      const problems = settingsProblems(settings)
      if (problems.length > 0) {
        throw createTypeError(['Invalid logs settings:', ...problems.map((problem) => `  - ${problem}`)].join('\n'))
      }
      const { tenant } = settings
      const stores = deps.openStores(values.data.LOGS_DATA_DIR, context.report)
      const { lines } = stores
      const callerKeys = fromEntries(
        settings.callers.map((caller) => [
          caller.name,
          {
            // why: a key not set yet is one nobody holds, so the caller is refused like any wrong key and nothing else changes
            secret: values.keys[caller.variable] ?? unheldKey(),
            tenant,
            roles: [caller.role === 'operator' ? 'lines:read' : 'lines:write'],
            scopes: null,
          },
        ])
      )
      const callers = requireIdentity([serviceKey({ realm: 'logs', keys: callerKeys as Parameters<typeof serviceKey>[0]['keys'] })], {
        challenge: null,
      })
      const callLimit = rateLimit<Identified>(
        {
          name: 'calls',
          // why: the counts of one minute are worth nothing after a restart, so they stay in the process and the file holds lines alone
          store: memoryKeyValueStore({}, { now }),
          limit: CALLS_PER_MINUTE,
          perMs: MINUTE_MS,
          subject: (_request, step) => ({ tenant, key: credentialKey(step.principal) }),
        },
        { now }
      )
      const handle = await startService(
        {
          port: values.http.PORT,
          host: values.http.HOST,
          steps: [
            health(),
            readiness({ checks: { store: async () => (await lines.query({ source: READY_PROBE, limit: 1 })).length === 0 } }),
            router({
              ...writerRoutes({ lines, callers: callers.step, callLimit, now }),
              ...operatorRoutes({ lines, callers: callers.step }),
            }),
          ],
        },
        { report: context.report }
      ).catch(async (error: unknown) => {
        await stores.close()
        throw error
      })
      const trim = startSchedule(
        { name: 'trim', everyMs: TRIM_EVERY_MS, maxTurnMs: TRIM_TURN_MS, turn: trimTurn({ lines, settings, now }) },
        { signal: context.signal, report: quietTurns(context.report) }
      )
      return {
        port: handle.port,
        close: async (): Promise<void> => {
          await trim.close()
          await handle.close()
          await stores.close()
        },
      }
    },
  })
}
