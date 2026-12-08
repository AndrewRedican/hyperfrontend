import type { Day } from './dates'
import type { DailyDownloads } from './model'
import type { RangeRequest } from './validate'
import {
  DOWNLOADS_API,
  MAX_RETRIES,
  MIN_REQUEST_GAP_MS,
  NpmStatsError,
  RATE_LIMIT_PAUSE_MS,
  REGISTRY_API,
  TRANSIENT_FAILURES,
} from './model'
import { validateCreatedResponse, validateLastDayResponse, validateRangeResponse } from './validate'

/** The subset of `fetch` the client needs: the service hands it one that stops with the service, a test one that answers from a table. */
export type FetchLike = (url: string) => Promise<Response>

/** How the client waits: the service hands it a wait that a stop cuts short, a test one that does not wait. */
export type SleepLike = (ms: number) => Promise<void>

/** What the client is built from. */
export interface NpmClientOptions {
  /** The transport */
  fetch: FetchLike
  /** The clock to wait on */
  sleep: SleepLike
  /** Least milliseconds between one request completing and the next starting; defaults to {@link MIN_REQUEST_GAP_MS} */
  minGapMs?: number
  /** Milliseconds the first retry of a rate-limited request waits, doubling after; defaults to {@link RATE_LIMIT_PAUSE_MS} */
  rateLimitPauseMs?: number
  /** Times a transient failure is retried; defaults to {@link MAX_RETRIES} */
  maxRetries?: number
  /** Where npm serves download counts from; defaults to {@link DOWNLOADS_API} */
  downloads?: string
  /** Where npm serves package metadata from; defaults to {@link REGISTRY_API} */
  registry?: string
}

/** The three things the collector asks npm. */
export interface NpmClient {
  /**
   * Fetch one span of daily counts and check it against the request.
   *
   * @param request - The package and span
   * @returns The validated daily records
   */
  fetchRange(request: RangeRequest): Promise<DailyDownloads[]>
  /**
   * Ask which day npm has most recently finished counting.
   *
   * @param packageName - Any published package; the answer is the same for all of them
   * @returns The newest counted day
   */
  fetchLastDay(packageName: string): Promise<Day>
  /**
   * Ask when a package was first published.
   *
   * @param packageName - Full npm package name
   * @returns The UTC day of the package's creation
   */
  fetchCreated(packageName: string): Promise<Day>
  /** How many requests reached the network, retries included */
  readonly requestCount: number
}

/**
 * Encode a package name for a URL path, keeping the scope's `@`.
 *
 * @param packageName - Full npm package name
 * @returns The name with its slash percent-encoded, as npm expects
 */
function encodePackage(packageName: string): string {
  return packageName.replaceAll('/', '%2F')
}

/**
 * Turn an HTTP status into the failure it signals.
 *
 * @param status - The status code
 * @param packageName - The package the request was about
 * @param url - The request URL
 * @returns The classified error
 */
function classifyStatus(status: number, packageName: string, url: string): NpmStatsError {
  if (status === 404) {
    return new NpmStatsError(
      'package-not-found',
      `npm knows no package ${packageName}; is it published, and spelled as in its package.json? (${url})`
    )
  }
  if (status === 429) {
    return new NpmStatsError('rate-limited', `npm rate-limited the request for ${packageName} (HTTP 429, ${url})`)
  }
  if (status >= 500) {
    return new NpmStatsError('unavailable', `npm answered ${packageName} with HTTP ${status} (${url})`)
  }
  return new NpmStatsError('request-rejected', `npm rejected the request for ${packageName} with HTTP ${status} (${url})`)
}

/**
 * A paced, retrying client for npm's download and registry APIs.
 *
 * Requests go out one at a time. After each one completes, successfully or
 * not, the client waits at least the configured gap before starting the
 * next, so a whole refresh is a slow, polite trickle rather than a burst. A
 * request that fails for a transient reason (the API is down, or asks for a
 * pause) is retried with doubling backoff on top of that gap; a request that
 * fails for any other reason is not retried, because retrying a missing
 * package or a changed schema would only delay the same answer. A request
 * npm rate-limits waits far longer than one a failing server gets, because
 * the limit is a window that has to pass rather than a fault that may clear.
 *
 * Every response is validated before it is returned, so a caller only ever
 * sees data that matches what it asked for.
 *
 * @param options - The transport, the clock, and the pacing
 * @returns A client that paces, retries and validates every request
 *
 * @example Reading a week of counts
 * ```typescript
 * const client = createNpmClient({ fetch: (url) => fetch(url), sleep: async (ms) => void (await sleep(ms, signal)) })
 * const week = await client.fetchRange({ package: '@hyperfrontend/features', start: '2026-09-01', end: '2026-09-07' })
 * ```
 */
export function createNpmClient(options: NpmClientOptions): NpmClient {
  const transport = options.fetch
  const sleep = options.sleep
  const minGapMs = options.minGapMs ?? MIN_REQUEST_GAP_MS
  const rateLimitPauseMs = options.rateLimitPauseMs ?? RATE_LIMIT_PAUSE_MS
  const maxRetries = options.maxRetries ?? MAX_RETRIES
  const downloads = options.downloads ?? DOWNLOADS_API
  const registry = options.registry ?? REGISTRY_API
  let requestCount = 0
  let paced = false

  const requestJson = async (url: string, packageName: string): Promise<unknown> => {
    // why: the gap is measured from the completion of the previous request, so it is taken before each request rather than after, and the first request of a run waits for nothing
    if (paced) await sleep(minGapMs)
    paced = true
    requestCount += 1

    let response: Response
    try {
      response = await transport(url)
    } catch (error) {
      throw new NpmStatsError('unavailable', `npm could not be reached for ${packageName}: ${String(error)} (${url})`)
    }
    if (!response.ok) throw classifyStatus(response.status, packageName, url)

    const contentType = response.headers.get('content-type') ?? ''
    if (!contentType.includes('json')) {
      throw new NpmStatsError(
        'schema-drift',
        `npm answered ${packageName} with ${contentType || 'no content type'} rather than JSON (${url})`
      )
    }
    try {
      return await response.json()
    } catch (error) {
      throw new NpmStatsError('malformed-json', `npm answered ${packageName} with unreadable JSON: ${String(error)} (${url})`)
    }
  }

  const withRetries = async (url: string, packageName: string, attempt = 0): Promise<unknown> => {
    try {
      return await requestJson(url, packageName)
    } catch (error) {
      if (!(error instanceof NpmStatsError) || !TRANSIENT_FAILURES.includes(error.kind) || attempt >= maxRetries) throw error
      await sleep(error.kind === 'rate-limited' ? rateLimitPauseMs * 2 ** attempt : minGapMs * 2 ** (attempt + 1))
      return withRetries(url, packageName, attempt + 1)
    }
  }

  return {
    async fetchRange(request) {
      const url = `${downloads}/range/${request.start}:${request.end}/${encodePackage(request.package)}`
      return validateRangeResponse(await withRetries(url, request.package), request)
    },
    async fetchLastDay(packageName) {
      const url = `${downloads}/point/last-day/${encodePackage(packageName)}`
      return validateLastDayResponse(await withRetries(url, packageName), packageName)
    },
    async fetchCreated(packageName) {
      const url = `${registry}/${encodePackage(packageName)}`
      return validateCreatedResponse(await withRetries(url, packageName), packageName)
    },
    get requestCount() {
      return requestCount
    },
  }
}
