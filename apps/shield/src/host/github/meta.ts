import type { AddressRange } from '@hyperfrontend/server/shield'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { parseRange } from '@hyperfrontend/server/shield'

/** A request for GitHub's meta document. */
export interface MetaRequest {
  /** Aborts the read. */
  readonly signal: AbortSignal
  /** What the request asks for. */
  readonly headers: Readonly<Record<string, string>>
}

/** The transport of a request for GitHub's meta document. */
export type MetaFetch = (url: string, request: MetaRequest) => Promise<Response>

/** Where GitHub's published ranges are read. */
export interface GithubMetaOptions {
  /** GitHub's API origin, `https://api.github.com`. */
  readonly api: string
  /** The groups of the meta document read, `actions`, `hooks`, `api`, `web`, `git`. */
  readonly groups: readonly string[]
  /** The transport. */
  readonly fetch: MetaFetch
}

/**
 * Reads the groups of GitHub's meta document that are asked for, leaving out a range that does not parse.
 *
 * @param body - The document's text.
 * @param groups - The names of the groups.
 * @returns The ranges, or `null` when the document holds none of the groups as a list.
 *
 * @example Reading the runners' ranges
 * ```typescript
 * githubRanges('{"actions":["203.0.113.0/24"],"web":["2001:db8::/32"]}', ['actions'])?.map((range) => range.text) // => ['203.0.113.0/24']
 * githubRanges('{"web":[]}', ['actions']) // => null
 * ```
 */
export function githubRanges(body: string, groups: readonly string[]): AddressRange[] | null {
  const document = parse(body) as Readonly<Record<string, unknown>> | null
  const lists = groups.map((group) => document?.[group]).filter((list): list is unknown[] => isArray(list))
  if (lists.length === 0) {
    return null
  }
  return lists
    .flat()
    .map((text) => (typeof text === 'string' ? parseRange(text) : null))
    .filter((range): range is AddressRange => range !== null)
}

/**
 * Builds the reader of GitHub's published ranges: the meta document under its API origin, the groups asked for.
 *
 * @param options - The API origin, the groups and the transport.
 * @returns A function that reads the ranges; it rejects when GitHub answers anything but 200 or a document without the groups.
 *
 * @example Reading the ranges of the pipeline's runners and the hooks
 * ```typescript
 * const read = githubMetaRanges({ api: 'https://api.github.com', groups: ['actions', 'hooks'], fetch })
 * const ranges = await read(AbortSignal.timeout(30000))
 * ```
 */
export function githubMetaRanges(options: GithubMetaOptions): (signal: AbortSignal) => Promise<AddressRange[]> {
  return async (signal) => {
    const answer = await options.fetch(`${options.api}/meta`, {
      signal,
      headers: { Accept: 'application/json', 'User-Agent': 'hyperfrontend-shield' },
    })
    if (answer.status !== 200) {
      throw createError(`GitHub's meta document answered ${answer.status}`)
    }
    const ranges = githubRanges(await answer.text(), options.groups)
    if (ranges === null) {
      throw createError("GitHub's meta document holds none of the groups")
    }
    return ranges
  }
}
