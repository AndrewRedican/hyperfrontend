/* lint-disable workspace/lib-require-jsdoc-example */
import type { RunStateFetch, RunStateRequestInit, RunStateResponse } from './types'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isRecord } from '../rules'

// note: How long one request may go unanswered before it counts as no answer; a graph of 8 MiB has to fit in it.
const REQUEST_TIMEOUT_MS = 60000

// note: A Retry-After the service writes: whole seconds. A date is not read, and the writer's own schedule applies instead.
const SECONDS = /^[0-9]{1,6}$/

/**
 * Sends one request and answers what came back, or null where nothing did: the request failed, or it outlived its timeout.
 *
 * @param fetch - How a request is sent.
 * @param address - The whole address.
 * @param init - The method, the headers and the body.
 * @returns The answer, or null.
 */
export async function exchange(fetch: RunStateFetch, address: string, init: RunStateRequestInit): Promise<RunStateResponse | null> {
  try {
    return await fetch(address, { ...init, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  } catch {
    // why: a refused connection, a reset and a timeout are one case to every caller: the service did not answer
    return null
  }
}

/**
 * Reads how long an answer asked the caller to wait.
 *
 * @param response - The answer.
 * @returns The wait in milliseconds, or null where the answer named none in seconds.
 */
export function retryAfterMs(response: RunStateResponse): number | null {
  const value = response.headers.get('retry-after')
  return value !== null && SECONDS.test(value) ? +value * 1000 : null
}

/**
 * Reads the code of a refused write from its body, `{ schema, code, member }`. A refusal the kernel answers before the handler has no body.
 *
 * @param response - The answer.
 * @returns The code, or null where the body holds none.
 */
export async function refusalCode(response: RunStateResponse): Promise<string | null> {
  try {
    const body: unknown = parse(await response.text())
    return isRecord(body) && typeof body['code'] === 'string' ? body['code'] : null
  } catch {
    // why: an empty body, a body that is no JSON and a body that cannot be read all say the same: no code
    return null
  }
}
