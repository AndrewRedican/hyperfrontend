/** Why a request to npm or to the repository's host gave nothing to keep: it went unanswered or failed, it was refused for its rate, or what it answered has no shape the service reads. */
export type UpstreamFailure = 'unavailable' | 'rate-limited' | 'malformed'

/**
 * A failure of a request to a service the statistics service reads from, with its kind, so a turn's line names it.
 */
export class UpstreamError extends Error {
  /** What went wrong, as a category. */
  readonly kind: UpstreamFailure

  /**
   * Builds a classified failure.
   *
   * @param kind - What went wrong, as a category.
   * @param message - What happened, written for the person who has to fix it.
   */
  constructor(kind: UpstreamFailure, message: string) {
    super(message)
    this.name = 'UpstreamError'
    this.kind = kind
  }
}

/** Sends one request with the headers given: the transport of a turn, which a stop or the request's own deadline cuts short. */
export type Transport = (url: string, headers: Readonly<Record<string, string>>) => Promise<Response>

/** Sends requests one at a time, the courtesy gap after each. */
export interface Paced {
  /** Sends a request once the gap after the previous one has passed; a request that fails to reach the service throws an `unavailable` failure. */
  request(url: string, headers: Readonly<Record<string, string>>): Promise<Response>
}

/**
 * Paces the requests of one turn: the first goes at once, each later one after the gap from the moment the one before it was answered.
 *
 * @param transport - Sends one request.
 * @param sleep - Waits, cut short by a stop.
 * @param gapMs - The courtesy gap between two requests, in milliseconds.
 * @param sent - Told how many requests were sent, as each is.
 * @returns The paced sender.
 *
 * @example Two requests a second apart
 * ```typescript
 * const paced = pacedRequests((url, headers) => fetch(url, { headers }), (ms) => sleep(ms), 1000, (count) => annotate('requests', count))
 * await paced.request('https://registry.npmjs.org/@hyperfrontend%2Fnexus/latest')
 * await paced.request('https://registry.npmjs.org/@hyperfrontend%2Ffeatures/latest') // a second later
 * ```
 */
export function pacedRequests(
  transport: Transport,
  sleep: (ms: number) => Promise<void>,
  gapMs: number,
  sent: (count: number) => void
): Paced {
  let count = 0
  return {
    request: async (url, headers) => {
      if (count > 0) await sleep(gapMs)
      count += 1
      sent(count)
      try {
        return await transport(url, headers)
      } catch (error) {
        throw new UpstreamError('unavailable', `${url} could not be reached: ${String(error)}`)
      }
    },
  }
}

/**
 * Reads a response's body as JSON.
 *
 * @param response - An answer whose status the caller has already read.
 * @param what - What was asked, for the failure.
 * @returns The parsed body.
 * @throws {UpstreamError} `malformed` for a body that is no JSON.
 *
 * @example
 * ```typescript
 * const manifest = await jsonOf(await paced.request(address), '@hyperfrontend/nexus@latest')
 * ```
 */
export async function jsonOf(response: Response, what: string): Promise<unknown> {
  try {
    return await response.json()
  } catch (error) {
    throw new UpstreamError('malformed', `${what} answered unreadable JSON: ${String(error)}`)
  }
}

/**
 * The kind a failed turn's line names.
 *
 * @param error - Whatever the turn threw.
 * @returns The failure's own kind, or `fault` for anything not classified.
 *
 * @example
 * ```typescript
 * failureKind(new UpstreamError('rate-limited', 'GitHub refused the request')) // => 'rate-limited'
 * failureKind(new Error('the volume is full')) // => 'fault'
 * ```
 */
export function failureKind(error: unknown): string {
  return error instanceof UpstreamError ? error.kind : 'fault'
}
