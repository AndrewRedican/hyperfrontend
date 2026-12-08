import type { StatisticsSettings } from '../settings'
import type { StatisticsStores } from '../statistics'
import type { FakeGithub } from './fake-github'
import type { FakeNpm } from './fake-npm'
import { EventEmitter } from 'node:events'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { runService } from '@hyperfrontend/server'
import { memoryKeyValueStore, memoryMetadataStore } from '@hyperfrontend/server/store'
import { waitUntil } from '@hyperfrontend/testing'
import config from '../../service.config'
import { defineStatistics } from '../statistics'
import { createFakeGithub, GITHUB_API } from './fake-github'

/** The one site the running service lets read it from a browser. */
export const SITE = 'https://site.example'

/** The settings a spec's service is built with: the tracked packages of the real ones, read from the fakes' addresses. */
export const SETTINGS: StatisticsSettings = {
  packages: config.immutable.packages,
  repository: 'https://github.com/acme/app',
  upstream: { npmRegistry: 'https://registry.test', npmDownloads: 'https://downloads.test', repositoryApi: GITHUB_API },
}

/** What a spec may change about a run. */
export interface RunOptions {
  /** Environment variables laid over the run's defaults; an undefined value removes the variable */
  env?: Record<string, string | undefined>
  /** The clock the service reads; a fixed instant when omitted */
  now?: () => number
  /** The stores the service runs on; fresh memory stores when omitted, so a spec that hands the same ones to two runs reads back what the first wrote */
  stores?: StatisticsStores
  /** The GitHub the repository's facts are read from; one that answers when omitted */
  github?: FakeGithub
  /** The settings the service is built with; {@link SETTINGS} when omitted */
  settings?: StatisticsSettings
}

/**
 * Fresh memory stores, as a volume that holds nothing yet.
 *
 * @returns The stores, whose close does nothing so that a later run may reopen them.
 *
 * @example Two runs on one volume
 * ```typescript
 * const stores = memoryStores()
 * await whileRunning(npm, { stores }, collectOnce)
 * await whileRunning(npm, { stores }, readBack)
 * ```
 */
export function memoryStores(): StatisticsStores {
  return { metadata: memoryMetadataStore(), limits: memoryKeyValueStore(), close: () => promiseResolve() }
}

/** A statistics service running against a fake npm, with a stand-in for its process. */
export interface RunningStatistics {
  /** The address the service answers on */
  readonly origin: string
  /** The line of every collection reported so far, in order: each entry the runner wrote that starts with `turn schedule=collect ` */
  readonly lines: string[]
  /** The line of every turn of any schedule reported so far, in order */
  readonly turns: string[]
  /** Everything written to standard error so far, one entry per write */
  readonly standardError: string[]
  /** Asks the service to stop, as its platform would, and resolves with its exit code */
  stop(): Promise<number>
}

/** The outcome of a run that never started. */
export interface RefusedStatistics {
  /** The exit code the runner ended with */
  readonly exitCode: number
  /** Everything the runner wrote to its standard streams */
  readonly output: string
}

/** A run of the statistics service under a stand-in for its process. */
interface Launched {
  /** The exit code of the run, settled once the service has stopped or refused to start */
  exitCode: Promise<number>
  /** Everything the runner wrote to its standard streams, one entry per write */
  written: string[]
  /** The entries among them that went to standard error */
  standardError: string[]
  /** Sends the stand-in process a signal */
  emit: (signal: string) => void
}

/**
 * Start the runner on the statistics service with a stand-in for the process.
 *
 * @param npm - The npm the service collects from
 * @param options - See {@link RunOptions}
 * @returns The run's exit code, what the runner wrote, what of it went to standard error, and the stand-in process
 */
function launch(npm: FakeNpm, options: RunOptions): Launched {
  const written: string[] = []
  const standardError: string[] = []
  const output = {
    write: (text: string, done?: () => void): void => {
      written.push(text)
      done?.()
    },
  }
  const errorOutput = {
    write: (text: string, done?: () => void): void => {
      standardError.push(text)
      output.write(text, done)
    },
  }
  const fake = assign(new EventEmitter(), {
    // why: port 0 lets the operating system pick a free port, the loopback interface keeps the listener off the network, no gap between requests keeps a collection of every tracked package within a few milliseconds, and the info level shows the line of every turn
    env: {
      PORT: '0',
      HOST: '127.0.0.1',
      STATISTICS_ALLOWED_ORIGINS: SITE,
      STATISTICS_DATA_DIR: '/nowhere',
      STATISTICS_COLLECT_EVERY: '20ms',
      STATISTICS_REQUEST_GAP: '0ms',
      STATISTICS_LOG_LEVEL: 'info',
      ...options.env,
    },
    platform: process.platform,
    stdout: output,
    stderr: errorOutput,
    exit: () => undefined,
  })
  const stores = options.stores ?? memoryStores()
  const github = options.github ?? createFakeGithub()
  const service = defineStatistics({
    settings: options.settings ?? SETTINGS,
    fetch: (url, init) => (url.startsWith(GITHUB_API) ? github.fetch(url, init) : npm.fetch(url, init)),
    now: options.now ?? (() => dateParse('2026-09-12T12:00:00.000Z')),
    openStores: () => stores,
  })
  // why: a null build says the service runs from its sources, so no release is looked for beside the spec
  return { exitCode: runService(service, { process: fake, build: null }), written, standardError, emit: (signal) => fake.emit(signal) }
}

/**
 * Run the statistics service until a spec stops it.
 *
 * @param npm - The npm the service collects from
 * @param options - See {@link RunOptions}
 * @returns The running service
 * @throws {Error} When the service exits before it has started, with everything it wrote
 *
 * @example
 * ```typescript
 * const running = await runStatistics(createFakeNpm('2026-09-11'))
 * const response = await fetch(new URL('/v1/downloads', running.origin))
 * await running.stop()
 * ```
 */
export async function runStatistics(npm: FakeNpm, options: RunOptions = {}): Promise<RunningStatistics> {
  const run = launch(npm, options)
  let ended: number | undefined
  void run.exitCode.then((code) => {
    ended = code
  })
  const started = await waitUntil(
    () => {
      // why: a service that refuses to boot has said why on its streams, and that is the failure worth reading
      if (ended !== undefined) throw createError(`the service exited with code ${ended} before it started:\n${run.written.join('')}`)
      return run.written.find((line) => line.startsWith('started port='))
    },
    { timeout: 10000 }
  )
  return {
    origin: `http://127.0.0.1:${started.slice('started port='.length).trim()}`,
    get lines(): string[] {
      return run.written.filter((entry) => entry.startsWith('turn schedule=collect '))
    },
    get turns(): string[] {
      return run.written.filter((entry) => entry.startsWith('turn '))
    },
    standardError: run.standardError,
    stop: () => {
      // why: the runner holds the process until the service is stopped; once it has stopped nothing listens for the signal
      run.emit('SIGTERM')
      return run.exitCode
    },
  }
}

/**
 * Run the statistics service for as long as a body of work takes, and stop it whatever the work did.
 *
 * @param npm - The npm the service collects from
 * @param options - See {@link RunOptions}
 * @param work - The work the service is kept running for
 * @returns What the work returned
 *
 * @example
 * ```typescript
 * const status = await whileRunning(createFakeNpm('2026-09-11'), {}, async (running) => (await fetch(new URL('/healthz', running.origin))).status)
 * ```
 */
export async function whileRunning<Result>(
  npm: FakeNpm,
  options: RunOptions,
  work: (running: RunningStatistics) => Promise<Result>
): Promise<Result> {
  const running = await runStatistics(npm, options)
  try {
    return await work(running)
  } finally {
    await running.stop()
  }
}

/**
 * Run the statistics service with an environment it must refuse.
 *
 * @param npm - The npm the service would collect from
 * @param options - See {@link RunOptions}
 * @returns The exit code and what the runner wrote
 *
 * @example
 * ```typescript
 * const refused = await refuseStatistics(createFakeNpm('2026-09-11'), { env: { STATISTICS_ALLOWED_ORIGINS: undefined } })
 * refused.exitCode // 78
 * ```
 */
export async function refuseStatistics(npm: FakeNpm, options: RunOptions): Promise<RefusedStatistics> {
  const run = launch(npm, options)
  return { exitCode: await run.exitCode, output: run.written.join('') }
}
