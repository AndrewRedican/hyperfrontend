import type { ForgeEnvironment, ForgeOptions } from '@hyperfrontend/forge/service'
import type { ServiceDefinition } from '@hyperfrontend/server'
import { EventEmitter } from 'node:events'
import { defineForge } from '@hyperfrontend/forge/service'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { runService } from '@hyperfrontend/server'
import { waitUntil } from '@hyperfrontend/testing'
import { SPEC_SETTINGS, SPEC_VARIABLES } from './settings'

/** What a spec says of its instance. */
export interface InstanceSetup {
  /** Its data directory, which exists. */
  readonly dataDir: string
  /** Variables beside those every instance of the specs has. */
  readonly env?: Readonly<Record<string, string>>
  /** The README render worker's module; none when omitted. */
  readonly readmeWorker?: ForgeOptions['readmeWorker']
  /** What is made of the definition before it is run; nothing when omitted. */
  readonly wrap?: (forge: ServiceDefinition<ForgeEnvironment>) => ServiceDefinition<ForgeEnvironment>
}

/** An instance under the runner, with a stand-in for its process. */
export interface SpecInstance {
  /** The address it answers on. */
  readonly origin: string
  /** Everything the runner wrote. */
  readonly written: readonly string[]
  /** Asks it to stop, as its platform would, and resolves with its exit code. */
  stop(): Promise<number>
}

// note: 60s bounds the wait on a started line: a start asks Git its version and opens a database, and a loaded machine does both slowly.
const START_MS = 60000

/** What stops each instance still running, so that a suite that fails early can stop them all. */
const running = createSet<() => Promise<number>>()

/**
 * Stops every instance a suite left running and waits until each has ended, so that its directory can be removed.
 */
export async function stopInstances(): Promise<void> {
  await promiseAll([...running].map((stop) => stop()))
}

/**
 * Starts an instance on the specs' settings through the runner, on its default stores and a port the operating system picks.
 *
 * @param setup - What the spec says of it.
 * @returns The instance, once it wrote its started line.
 */
export async function startInstance(setup: InstanceSetup): Promise<SpecInstance> {
  const written: string[] = []
  const output = {
    write: (text: string, done?: () => void): void => {
      written.push(text)
      done?.()
    },
  }
  const fake = assign(new EventEmitter(), {
    env: {
      ...SPEC_VARIABLES,
      PORT: '0',
      HOST: '127.0.0.1',
      FORGE_ORIGIN: 'http://127.0.0.1:8080',
      FORGE_DATA_DIR: setup.dataDir,
      ...setup.env,
    },
    platform: process.platform,
    stdout: output,
    stderr: output,
    exit: () => undefined,
  })
  const forge = defineForge({
    settings: SPEC_SETTINGS,
    ...(setup.readmeWorker === undefined ? {} : { readmeWorker: setup.readmeWorker }),
  })
  // why: a null build says the service runs from its sources, so no release is looked for beside the spec
  const exitCode = runService(setup.wrap?.(forge) ?? forge, { process: fake, build: null })
  const stop = (): Promise<number> => {
    fake.emit('SIGTERM')
    return exitCode
  }
  running.add(stop)
  let ended: number | undefined
  void exitCode.then((code) => {
    ended = code
    running.delete(stop)
  })
  const line = await waitUntil(() => (ended === undefined ? written.find((text) => text.startsWith('started port=')) : 'ended'), {
    timeout: START_MS,
  })
  // why: a service that refuses to boot has said why on its streams, and that is the failure worth reading
  if (ended !== undefined) throw createError(`the instance exited with code ${ended} before it started:\n${written.join('')}`)
  return { origin: `http://127.0.0.1:${line.slice('started port='.length).trim()}`, written, stop }
}
