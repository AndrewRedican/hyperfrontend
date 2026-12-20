/**
 * Releases on GitHub: a release page found by its tag, one created with its notes, and a file
 * attached to one, replacing a file of the same name.
 *
 * @module host/github/releases
 */

import type { Capability, NewRelease, Release, ReleaseAsset, Releases } from '@hyperfrontend/forge'
import type { FetchLike, GitHubEnvironment } from './api'
import { ReadableStream } from 'node:stream/web'
import { absent, forgeError, present } from '@hyperfrontend/forge'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { answeredError, apiUrlOf, githubHeaders } from './api'

/** What the release endpoints answer, as far as it is read. */
interface ReleaseAnswer {
  /** The release's page. */
  readonly html_url?: unknown
  /** Where its files are uploaded, a template ending in `{?name,label}`. */
  readonly upload_url?: unknown
  /** The files attached to it. */
  readonly assets?: readonly AssetAnswer[]
}

/** A file attached to a release, as far as it is read. */
interface AssetAnswer {
  /** Its id. */
  readonly id?: unknown
  /** Its name. */
  readonly name?: unknown
}

/** The status GitHub answers for a tag without a release. */
const NOT_FOUND = 404

/**
 * A release as the contract reads it.
 *
 * @param tag - The tag it is of
 * @param text - What GitHub answered
 * @returns The release, its page empty where the answer names none
 */
function releaseOf(tag: string, text: string): Release {
  const { html_url: url } = parse(text) as ReleaseAnswer
  return { tag, url: typeof url === 'string' ? url : '' }
}

/**
 * Where a release's files are uploaded: the address its answer names, without the template that ends it.
 *
 * @param release - The release as GitHub answered it
 * @param name - The name the file has on the release
 * @returns The address the file is sent to
 * @throws {ForgeError} `unavailable` where the answer names no address
 */
function uploadUrlOf(release: ReleaseAnswer, name: string): string {
  const template = release.upload_url
  if (typeof template !== 'string') throw forgeError('unavailable', 'the release names no address to upload its files to')
  const brace = template.indexOf('{')
  return `${brace === -1 ? template : template.slice(0, brace)}?name=${encodeURIComponent(name)}`
}

/**
 * The releases of the repository a job runs for.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The releases, or the reason there are none when the environment lacks the token or repository
 */
export function githubReleases(env: GitHubEnvironment, request: FetchLike): Capability<Releases> {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return absent('no GitHub token or repository')
  const base = `${apiUrlOf(env)}/repos/${repository}/releases`
  return present({
    find: async (tag: string) => {
      const url = `${base}/tags/${encodeURIComponent(tag)}`
      const response = await request(url, { headers: githubHeaders(token) })
      if (response.status === NOT_FOUND) return null
      if (!response.ok) throw answeredError('GET', url, response.status)
      return releaseOf(tag, await response.text())
    },
    create: async (release: NewRelease) => {
      const body = { tag_name: release.tag, name: release.title, body: release.notes, draft: false, prerelease: release.prerelease }
      const response = await request(base, { method: 'POST', headers: githubHeaders(token), body: stringify(body) })
      if (!response.ok) throw answeredError('POST', base, response.status)
      return releaseOf(release.tag, await response.text())
    },
    attach: async (tag: string, asset: ReleaseAsset) => {
      const url = `${base}/tags/${encodeURIComponent(tag)}`
      const found = await request(url, { headers: githubHeaders(token) })
      // why: the release job cuts the release before the native builds are dispatched, so its absence is a fault, not an answer
      if (found.status === NOT_FOUND) throw forgeError('refused', `no release of ${tag} to attach ${asset.name} to`, { detail: tag })
      if (!found.ok) throw answeredError('GET', url, found.status)
      const release = parse(await found.text()) as ReleaseAnswer
      for (const held of release.assets ?? []) {
        if (held.name !== asset.name || typeof held.id !== 'number') continue
        const removal = `${base}/assets/${held.id}`
        const removed = await request(removal, { method: 'DELETE', headers: githubHeaders(token) })
        // why: a file another job removed first is gone all the same
        if (!removed.ok && removed.status !== NOT_FOUND) throw answeredError('DELETE', removal, removed.status)
      }
      const upload = uploadUrlOf(release, asset.name)
      const sent = await request(upload, {
        method: 'POST',
        headers: { ...githubHeaders(token), 'content-type': asset.contentType, 'content-length': String(asset.size) },
        body: ReadableStream.from(asset.content()),
        duplex: 'half',
      })
      if (!sent.ok) throw answeredError('POST', upload, sent.status)
    },
  })
}
