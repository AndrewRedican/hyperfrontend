/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostEnvironment } from '../../host-environment'
import type { Releases } from '../../releases'
import type { HostRecord } from '../record'
import type { Loopback, ReceivedRequest, SentAnswer } from './server'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { githubReleases } from '../../github/releases'
import { GITHUB_NO_COMMIT, GITHUB_NO_RELEASE, GITHUB_RELEASE, GITHUB_TAGGED_COMMIT } from './recorded/releases-github'
import { serveLoopback } from './server'
import { TOKEN } from './stand-in'

/** What a stand-in of GitHub's releases starts with, and where it departs from what GitHub does. */
export interface ReleasesStandInOptions {
  /** The tags it holds a commit for, each the recorded commit. `v1.0.0` when left out. */
  readonly tags?: readonly string[]
  /** The tags it holds a published release of, each the recorded release with no file. */
  readonly released?: readonly string[]
  /** The files of the first release, as GitHub lists them. */
  readonly files?: readonly HostRecord[]
  /** Whether the releases it makes are immutable. */
  readonly immutable?: boolean
  /** Whether another call removes each file just before the adapter's removal of it arrives, which then finds nothing. */
  readonly raced?: boolean
  /** The most records it puts on a page, whatever it is asked for. */
  readonly pageLength?: number
  /** Answers a request in place of GitHub; undefined leaves it to GitHub. */
  readonly instead?: (request: ReceivedRequest) => SentAnswer | undefined
  /** What the adapter is handed beside the repository and the token. */
  readonly environment?: Partial<HostEnvironment>
}

/** A GitHub on loopback that serves releases, and the adapter that speaks to it. */
export interface ReleasesStandIn extends Loopback {
  /** The adapter. */
  readonly releases: Releases
  /** The files of each release, by its id, as they are now. */
  readonly files: (id: number) => readonly HostRecord[]
}

// note: Where the repository's routes are below the API's root, and where its files are uploaded.
const REPOSITORY = '/api/v3/repos/acme/app'
const UPLOADS = '/api/uploads/repos/acme/app'

/**
 * Starts a GitHub on loopback that holds tags, releases and their files, with the routes and the statuses GitHub's documentation gives.
 *
 * @param options - What it holds, and where it departs from GitHub.
 * @returns The server and the adapter that speaks to it.
 */
export async function releasesStandIn(options: ReleasesStandInOptions = {}): Promise<ReleasesStandIn> {
  const { tags = ['v1.0.0'], released = [], pageLength = 100 } = options
  const releases = createMap<string, HostRecord>()
  const files = createMap<number, HostRecord[]>()
  let next = 1
  const make = (tag: string, origin: string): HostRecord => {
    const id = next
    next += 1
    const record = {
      ...GITHUB_RELEASE,
      id,
      tag_name: tag,
      immutable: options.immutable ?? false,
      html_url: `${origin}/acme/app/releases/tag/${tag}`,
    }
    releases.set(tag, record)
    files.set(id, id === 1 ? [...(options.files ?? [])] : [])
    return record
  }
  const tagIn = (urlPath: string, below: string): string => decodeURIComponent(urlPath.slice(below.length))

  const answer = (request: ReceivedRequest, origin: string): SentAnswer => {
    const { method, urlPath, query } = request
    if (method === 'GET' && urlPath.startsWith(`${REPOSITORY}/releases/tags/`)) {
      const found = releases.get(tagIn(urlPath, `${REPOSITORY}/releases/tags/`))
      return found === undefined ? { status: 404, body: GITHUB_NO_RELEASE } : { status: 200, body: found }
    }
    if (method === 'GET' && urlPath.startsWith(`${REPOSITORY}/commits/refs/tags/`)) {
      // how: GitHub answers the id alone, as text, for its media type of an id
      return tags.includes(tagIn(urlPath, `${REPOSITORY}/commits/refs/tags/`))
        ? { status: 200, headers: { 'content-type': 'application/vnd.github.sha' }, body: GITHUB_TAGGED_COMMIT }
        : { status: 422, body: GITHUB_NO_COMMIT }
    }
    if (method === 'POST' && urlPath === `${REPOSITORY}/releases`) {
      const tag = String(request.body?.['tag_name'])
      return releases.has(tag)
        ? {
            status: 422,
            body: { message: 'Validation Failed', errors: [{ resource: 'Release', code: 'already_exists', field: 'tag_name' }] },
          }
        : { status: 201, body: make(tag, origin) }
    }
    const listed = /^\/api\/v3\/repos\/acme\/app\/releases\/([0-9]+)\/assets$/.exec(urlPath)
    if (method === 'GET' && listed !== null) {
      const all = files.get(Number(listed[1])) ?? []
      const page = Number(query['page'] ?? '1')
      // how: GitHub links the next page while there is one, and names only the first on the last
      const link =
        all.length > page * pageLength ? `<${origin}${urlPath}?page=${page + 1}>; rel="next"` : `<${origin}${urlPath}?page=1>; rel="first"`
      return { status: 200, headers: { link }, body: all.slice((page - 1) * pageLength, page * pageLength) }
    }
    const removed = /^\/api\/v3\/repos\/acme\/app\/releases\/assets\/([0-9]+)$/.exec(urlPath)
    if (method === 'DELETE' && removed !== null) {
      const id = Number(removed[1])
      const holder = [...files.values()].find((held) => held.some((file) => file['id'] === id))
      if (holder === undefined) return { status: 404, body: { message: 'Not Found' } }
      holder.splice(
        holder.findIndex((file) => file['id'] === id),
        1
      )
      return options.raced === true ? { status: 404, body: { message: 'Not Found' } } : { status: 204 }
    }
    const upload = /^\/api\/uploads\/repos\/acme\/app\/releases\/([0-9]+)\/assets$/.exec(urlPath)
    if (method === 'POST' && upload !== null && urlPath.startsWith(UPLOADS)) {
      const held = files.get(Number(upload[1])) ?? []
      const name = query['name'] ?? ''
      if (held.some((file) => file['name'] === name)) {
        return {
          status: 422,
          body: { message: 'Validation Failed', errors: [{ resource: 'ReleaseAsset', code: 'already_exists', field: 'name' }] },
        }
      }
      const file = { id: 1000 + next, name, content_type: request.contentType, size: request.bytes.length, state: 'uploaded' }
      next += 1
      held.push(file)
      return { status: 201, body: file }
    }
    return { status: 404, body: { message: 'Not Found' } }
  }

  const server = await serveLoopback((request, origin) => options.instead?.(request) ?? answer(request, origin))
  for (const tag of released) make(tag, server.origin)
  const environment: HostEnvironment = {
    repository: {
      host: { kind: 'github', origin: server.origin, numbering: 'shared' },
      path: 'acme/app',
      base: `${server.origin}/acme/app`,
    },
    token: TOKEN,
    ...options.environment,
  }
  const { value } = githubReleases(environment)
  return { ...server, releases: value as Releases, files: (id) => files.get(id) ?? [] }
}
