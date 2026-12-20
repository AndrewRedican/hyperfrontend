/* lint-disable workspace/lib-require-jsdoc-example */
import type { CiFiles } from '../../ci-host'
import type { HostFetch, HostRequestInit } from '../../host-environment'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** Files held in memory, and every append made to them. */
export interface MemoryFiles extends CiFiles {
  /** The text of a file, or undefined where there is none. */
  textOf(path: string): string | undefined
  /** How many appends were made. */
  readonly appends: () => number
}

/** A request the fake `fetch` was sent. */
export interface SentRequest {
  /** The whole address. */
  readonly address: string
  /** What came with it. */
  readonly init: HostRequestInit
}

/** A fake `fetch` and what it was sent. */
export interface FakeFetch {
  /** The function to hand an adapter. */
  readonly fetch: HostFetch
  /** Every request, in order. */
  readonly sent: SentRequest[]
}

/**
 * Builds files held in memory. Reading a file that is not there throws, as `readFileSync` does.
 *
 * @param texts - The text of each file there is, by its path.
 * @returns The files, which also tell what each holds and how many appends were made.
 */
export function memoryFiles(texts: Readonly<Record<string, string>> = {}): MemoryFiles {
  const held = createMap(entries(texts))
  let appends = 0
  return {
    readText: (path) => {
      const text = held.get(path)
      if (text === undefined) throw createError(`ENOENT: no such file, open '${path}'`)
      return text
    },
    append: (path, text) => {
      appends += 1
      held.set(path, (held.get(path) ?? '') + text)
    },
    textOf: (path) => held.get(path),
    appends: () => appends,
  }
}

/**
 * Builds an answer of a host.
 *
 * @param status - The HTTP status of the answer.
 * @param body - The body, written as JSON unless it is text already; none for a status that may carry none.
 * @param headers - The answer's headers, by name.
 * @returns A `Response` that holds them.
 */
export function answer(status: number, body: unknown = {}, headers: Readonly<Record<string, string>> = {}): Response {
  const text = status === 204 || status === 304 ? null : typeof body === 'string' ? body : stringify(body)
  return new Response(text, { status, headers })
}

/**
 * Builds a fake `fetch` that records each request and answers it.
 *
 * @param respond - The answer to each request.
 * @returns The fake and the requests it was sent.
 */
export function fakeFetch(respond: (address: string) => Response | Promise<Response>): FakeFetch {
  const sent: SentRequest[] = []
  return {
    fetch: async (address, init) => {
      sent.push({ address, init })
      return respond(address)
    },
    sent,
  }
}
