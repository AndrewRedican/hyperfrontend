/**
 * A run sink for the specs of the chain hooks and the settling: it turns each show into the call a
 * check-run interface would get, so a spec reads the requests a run makes as creates, updates,
 * completions and publishes.
 *
 * @module pipeline/__test-utils__/sink
 */

import type { RunSink, SinkItem } from '@hyperfrontend/forge/runs'
import { forgeError } from '@hyperfrontend/forge'

/** What a call shows. */
export interface FakeOutput {
  /** The title. */
  readonly title: string
  /** The Markdown body. */
  readonly summary: string
}

/** The calls a sink's shows become. */
export interface FakeCheckApi {
  /** An item shown running for the first time; answers its handle. */
  create(name: string, commit: string): Promise<string>
  /** An item shown running again. */
  update(handle: string, output: FakeOutput): Promise<void>
  /** An item shown ended after it was shown running. */
  complete(handle: string, conclusion: string, output: FakeOutput): Promise<void>
  /** An item shown ended the first time it is shown. */
  publish(name: string, commit: string, conclusion: string, output: FakeOutput): Promise<void>
}

/**
 * What an item shows.
 *
 * @param item - What a show was given
 * @returns Its title and body
 */
function outputOf(item: SinkItem): FakeOutput {
  return { title: item.title, summary: item.body }
}

/**
 * A sink whose shows are the calls of a fake interface.
 *
 * @param api - The fake interface
 * @returns A sink that calls the fake interface
 */
export function sinkOf(api: FakeCheckApi): RunSink {
  return {
    show: async (item) => {
      if (item.handle !== undefined) {
        if (item.state === 'running') await api.update(item.handle, outputOf(item))
        else await api.complete(item.handle, item.state, outputOf(item))
        return item.handle
      }
      if (item.state === 'running') return api.create(item.name, item.commit)
      await api.publish(item.name, item.commit, item.state, outputOf(item))
      return ''
    },
  }
}

/**
 * The error a sink rejects with when its host refuses.
 *
 * @param message - What the host answered
 * @returns A forge error of kind refused
 */
export function refusal(message: string): Error {
  return forgeError('refused', message)
}
