import type { HttpAnswer, HttpCall, HttpFetch } from '../types'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

/** One step of a script: an answer, an error to reject with, a promise the spec settles later, or a function of the call. */
export type ScriptStep = HttpAnswer | Error | Promise<HttpAnswer> | ((call: HttpCall) => HttpAnswer | Promise<HttpAnswer>)

/** An `HttpFetch` that answers from a script and records its calls. */
export interface ScriptedFetch {
  /** The function to inject as `http`. Each call takes the next step of the script; with none left it takes the fallback, and without one it rejects. */
  readonly http: HttpFetch
  /** Every call made so far, in order. */
  readonly calls: HttpCall[]
  /** Adds steps to the end of the script. */
  queue(...steps: readonly ScriptStep[]): void
}

/**
 * Builds the answer a provider gives with a JSON body.
 *
 * @param status - The response status.
 * @param body - The value written as the JSON body.
 * @returns A frozen answer whose body is the JSON text of the value.
 *
 * @example Answering a key set
 * ```typescript
 * jsonAnswer(200, { keys: [] }) // { status: 200, body: <{"keys":[]}> }
 * ```
 */
export function jsonAnswer(status: number, body: unknown): HttpAnswer {
  return freeze({ status, body: Buffer.from(stringify(body)) })
}

/**
 * Builds an answer from a body held as text, such as a recorded document.
 *
 * @param status - The response status.
 * @param body - The body, exactly as a provider sent it.
 * @returns A frozen answer whose body is the bytes of the text.
 *
 * @example Answering a recorded discovery document
 * ```typescript
 * textAnswer(200, GOOGLE_DISCOVERY)
 * ```
 */
export function textAnswer(status: number, body: string): HttpAnswer {
  return freeze({ status, body: Buffer.from(body) })
}

/**
 * Builds an `HttpFetch` that makes no network call: it answers each call from the next step of a script and keeps every call for a spec to assert on.
 * A step that is a promise lets a spec hold an answer back and settle it when it chooses, which is how a provider that never answers is played.
 *
 * @param steps - The script, in the order the calls are answered.
 * @param fallback - Answers every call made once the script has run out; without it such a call rejects.
 * @returns The function to inject, its calls, and a way to extend the script.
 *
 * @example Answering one fetch and failing the next
 * ```typescript
 * const provider = scriptedFetch([jsonAnswer(200, { keys: [] }), new Error('down')])
 * const cache = remoteDocument({ ...source, http: provider.http })
 * await cache.get(context)
 * provider.calls.map((call) => call.url) // ['https://issuer.example/jwks']
 * ```
 */
export function scriptedFetch(
  steps: readonly ScriptStep[] = [],
  fallback?: (call: HttpCall) => HttpAnswer | Promise<HttpAnswer>
): ScriptedFetch {
  const script: ScriptStep[] = [...steps]
  const calls: HttpCall[] = []
  return freeze({
    http: async (call: HttpCall) => {
      calls.push(call)
      const step = script.length > 0 ? script.shift() : fallback
      if (step === undefined) {
        return promiseReject(createError('scripted fetch: the script holds no answer for this call'))
      }
      if (step instanceof Error) {
        return promiseReject(step)
      }
      return typeof step === 'function' ? step(call) : step
    },
    calls,
    queue: (...more: readonly ScriptStep[]) => void script.push(...more),
  })
}
