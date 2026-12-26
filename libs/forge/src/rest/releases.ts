/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostEnvironment } from '../host-environment'
import type { ReleaseAsset } from '../releases'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { forgeError } from '../error'
import { unexpectedAnswer } from './record'
import { isTagName } from './ref-name'

/** A host's own bound on the size of one file of a release. */
export interface AssetLimit {
  /** The size a file stays below, in bytes. */
  readonly below: number
  /** The bound, as the end of the sentence that refuses a file. */
  readonly words: string
}

// note: The characters of a file's name on a release, and its longest: a host that renames any other name would never find the file
// note: again to replace it, and one rule on every host lets one script attach the same file wherever it runs.
const ASSET_NAME = /^[A-Za-z0-9._-]+$/
const ASSET_NAME_MOST = 255

// note: The part of a media type before its parameters, and what the parameters may hold: visible ASCII and spaces.
const MEDIA_ESSENCE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+\/[!#$%&'*+.^_`|~0-9A-Za-z-]+ *$/
const MEDIA_PARAMETERS = /^[ -~]*$/

// note: The id of a commit, as SHA-1 or SHA-256 writes it.
const COMMIT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/

/** The media type a file is sent as to a host that keeps none. */
export const BYTES = 'application/octet-stream'

/**
 * Rejects a tag Git could not hold before anything is asked: one could also reach another route.
 *
 * @param tag - What a caller named the release by.
 * @returns The tag, encoded whole for a path.
 * @throws {ForgeError} `refused` for a tag Git's rule for a ref's name refuses.
 */
export function pathOfTag(tag: string): string {
  if (!isTagName(tag)) {
    throw forgeError('refused', 'A tag is a name Git takes for a ref, and this one is not.', { detail: 'release-tag' })
  }
  return encodeURIComponent(tag)
}

/**
 * Rejects a file a host would rename or refuse before anything is asked.
 *
 * @param asset - What is to be attached, checked before any call.
 * @param limit - The host's own bound on a file's size, or null where the host's operator sets it.
 * @throws {ForgeError} `refused` for a name, a media type or a size that is not taken as it is.
 */
export function checkAsset(asset: ReleaseAsset, limit: AssetLimit | null): void {
  const { name, contentType, size } = asset
  const named = name.length <= ASSET_NAME_MOST && ASSET_NAME.test(name) && !name.startsWith('.') && !name.endsWith('.')
  const semicolon = contentType.indexOf(';')
  const essence = semicolon === -1 ? contentType : contentType.slice(0, semicolon)
  const typed = MEDIA_ESSENCE.test(essence) && MEDIA_PARAMETERS.test(contentType)
  const sized = isSafeInteger(size) && size >= 0 && (limit === null || size < limit.below)
  if (!named || !typed || !sized) {
    throw forgeError(
      'refused',
      `A release's file has a name of at most 255 ASCII letters, digits, '.', '-' and '_' that neither starts nor ends with '.', a media type, and ${limit === null ? 'a size in whole bytes' : limit.words}.`,
      { detail: 'release-asset' }
    )
  }
}

/**
 * Reads the id of a commit a host answered, and rejects the answer that holds none.
 *
 * @param value - What the host answered where the id belongs.
 * @returns The id, as SHA-1 or SHA-256 writes it.
 */
export function commitIdOf(value: unknown): string {
  const id = typeof value === 'string' ? value.trim() : ''
  if (!COMMIT_ID.test(id)) throw unexpectedAnswer('the id of a commit')
  return id
}

/**
 * Tells whether the global `fetch` sends a stream as a body, by the check browsers document: a request that reads `duplex` and gives a
 * stream no media type of its own. Nothing is sent.
 *
 * @returns Whether a file can be sent with the global `fetch`.
 */
function globalFetchStreams(): boolean {
  try {
    let duplex = false
    const init = {
      method: 'POST',
      body: new ReadableStream(),
      get duplex() {
        duplex = true
        return 'half'
      },
    }
    const typed = new globalThis.Request('https://streams.invalid', init as RequestInit).headers.has('content-type')
    return duplex && !typed
  } catch {
    return false
  }
}

/**
 * Tells whether a file can be sent from where an adapter runs: with a `fetch` of the caller's own, which is trusted to send a stream, or
 * with a global one that does.
 *
 * @param environment - What the adapter was handed.
 * @returns Whether the adapter can attach a file.
 */
export function sendsFiles(environment: HostEnvironment): boolean {
  return environment.fetch !== undefined || globalFetchStreams()
}
