import type { RepositoryAddress } from './address/types'

/** What an adapter hands its `fetch`: the global `fetch` takes it as it is. */
export interface HostRequestInit {
  /** The HTTP method. */
  readonly method: string
  /** The request's headers, by name. */
  readonly headers: Readonly<Record<string, string>>
  /**
   * The JSON text of a write, or the bytes of an upload as a stream, absent on a read. A stream can be read once: a `fetch` that logs, signs
   * or replays a body reads a copy, and an adapter sends a new stream when it follows a redirect.
   */
  readonly body?: string | ReadableStream<Uint8Array>
  /** `half` beside a stream, as the global `fetch` requires; absent otherwise. */
  readonly duplex?: 'half'
  /** Always `manual`: an adapter follows a redirect itself, so the token never leaves for another origin. */
  readonly redirect: 'manual'
  /** Aborts a request the host does not answer in time. */
  readonly signal: AbortSignal
}

/** What an adapter reads of an answer's headers: the global `fetch`'s `Headers` has it. */
export interface HostResponseHeaders {
  /** One header's value, by its name in any case, or null where the answer has none. */
  get(name: string): string | null
}

/** What an adapter reads of an answer: the global `fetch`'s `Response` has it. */
export interface HostResponse {
  /** The HTTP status. */
  readonly status: number
  /** The answer's headers. */
  readonly headers: HostResponseHeaders
  /** The body as it arrives, or null where the answer has none. */
  readonly body: ReadableStream<Uint8Array> | null
}

/** How an adapter sends a request. The global `fetch` is one. */
export type HostFetch = (address: string, init: HostRequestInit) => Promise<HostResponse>

/** What an adapter's factory is handed: which repository it speaks for, and as whom. */
export interface HostEnvironment {
  /** The repository, as its remote names it. Null where none was found. */
  readonly repository: RepositoryAddress | null
  /** The token the host's API is called with. Null where there is none. */
  readonly token: string | null
  /** The root of the host's API. Derived from the repository's web origin when left out or null. */
  readonly apiRoot?: string | null
  /** Sends a request; the global `fetch` when left out. */
  readonly fetch?: HostFetch
}
