/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostEnvironment } from '../../host-environment'
import type { Releases } from '../../releases'
import type { HostRecord } from '../record'
import type { Loopback, ReceivedRequest, SentAnswer } from './server'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { forgejoReleases } from '../../forgejo/releases'
import { FORGEJO_FILE, FORGEJO_NOT_FOUND, FORGEJO_RELEASE, FORGEJO_TAG, FORGEJO_TAKEN } from './recorded/releases-forgejo'
import { serveLoopback } from './server'
import { TOKEN } from './stand-in'

/** What a stand-in of Forgejo's releases starts with, and where it departs from what Forgejo does. */
export interface ForgejoReleasesOptions {
  /** The tags it holds, each naming the recorded commit. `v1.0.0` when left out. */
  readonly tags?: readonly string[]
  /** The tags it holds a published release of, each the recorded release with no file. */
  readonly released?: readonly string[]
  /** The tags it holds a draft of. */
  readonly drafts?: readonly string[]
  /** The files of the first release, as Forgejo lists them. */
  readonly files?: readonly HostRecord[]
  /** Whether another call removes each file just before the adapter's removal of it arrives, which then finds nothing. */
  readonly raced?: boolean
  /** Answers a request in place of Forgejo; undefined leaves it to Forgejo. */
  readonly instead?: (request: ReceivedRequest) => SentAnswer | undefined
  /** What the adapter is handed beside the repository and the token. */
  readonly environment?: Partial<HostEnvironment>
}

/** A Forgejo on loopback that serves releases, and the adapter that speaks to it. */
export interface ForgejoReleasesStandIn extends Loopback {
  /** The adapter. */
  readonly releases: Releases
  /** The files of each release, by its id, as they are now. */
  readonly files: (id: number) => readonly HostRecord[]
}

// note: Where the repository's routes are below the API's root.
const REPOSITORY = '/api/v1/repos/acme/app'

/**
 * Starts a Forgejo on loopback that holds tags, releases and their files, with the routes and the statuses Forgejo 17 answered.
 *
 * @param options - What it holds, and where it departs from Forgejo.
 * @returns The server and the adapter that speaks to it.
 */
export async function forgejoReleasesStandIn(options: ForgejoReleasesOptions = {}): Promise<ForgejoReleasesStandIn> {
  const { tags = ['v1.0.0'], released = [], drafts = [] } = options
  const releases = createMap<string, HostRecord>()
  const files = createMap<number, HostRecord[]>()
  let next = 1
  const make = (tag: string, origin: string, draft: boolean): HostRecord => {
    const id = next
    next += 1
    const record = { ...FORGEJO_RELEASE, id, tag_name: tag, draft, html_url: `${origin}/acme/app/releases/tag/${tag}` }
    releases.set(tag, record)
    files.set(id, id === 1 ? [...(options.files ?? [])] : [])
    return record
  }
  const tagIn = (urlPath: string, below: string): string => decodeURIComponent(urlPath.slice(below.length))

  const answer = (request: ReceivedRequest, origin: string): SentAnswer => {
    const { method, urlPath, query } = request
    if (method === 'GET' && urlPath.startsWith(`${REPOSITORY}/releases/tags/`)) {
      // how: Forgejo looks a release up without regard to the case of its tag
      const asked = tagIn(urlPath, `${REPOSITORY}/releases/tags/`).toLowerCase()
      const found = [...releases.values()].find((release) => (release['tag_name'] as string).toLowerCase() === asked)
      // how: Forgejo writes the files of a release in the release itself, every one of them
      return found === undefined
        ? { status: 404, body: FORGEJO_NOT_FOUND }
        : { status: 200, body: { ...found, assets: files.get(found['id'] as number) } }
    }
    if (method === 'GET' && urlPath.startsWith(`${REPOSITORY}/tags/`)) {
      const tag = tagIn(urlPath, `${REPOSITORY}/tags/`)
      return tags.includes(tag) ? { status: 200, body: { ...FORGEJO_TAG, name: tag } } : { status: 404, body: { message: tag } }
    }
    if (method === 'POST' && urlPath === `${REPOSITORY}/releases`) {
      const tag = String(request.body?.['tag_name'])
      const taken = [...releases.keys()].some((held) => held.toLowerCase() === tag.toLowerCase())
      return taken ? { status: 409, body: FORGEJO_TAKEN } : { status: 201, body: make(tag, origin, false) }
    }
    // how: the files of a release are at `releases/<id>/assets`, and one of them a segment further
    const [, , release, assets, file] = urlPath.slice(REPOSITORY.length).split('/')
    const held = assets === 'assets' ? files.get(Number(release)) : undefined
    if (method === 'DELETE' && held !== undefined) {
      const at = held.findIndex((entry) => entry['id'] === Number(file))
      if (at === -1) return { status: 404, body: FORGEJO_NOT_FOUND }
      held.splice(at, 1)
      return options.raced === true ? { status: 404, body: FORGEJO_NOT_FOUND } : { status: 204 }
    }
    if (method === 'POST' && held !== undefined) {
      // how: Forgejo takes a second file of a name beside the first, and keeps no media type
      const made = { ...FORGEJO_FILE, id: 1000 + next, name: query['name'] ?? '', size: request.bytes.length }
      next += 1
      held.push(made)
      return { status: 201, body: made }
    }
    return { status: 404, body: FORGEJO_NOT_FOUND }
  }

  const server = await serveLoopback((request, origin) => options.instead?.(request) ?? answer(request, origin))
  for (const tag of released) make(tag, server.origin, false)
  for (const tag of drafts) make(tag, server.origin, true)
  const environment: HostEnvironment = {
    repository: {
      host: { kind: 'forgejo', origin: server.origin, numbering: 'shared' },
      path: 'acme/app',
      base: `${server.origin}/acme/app`,
    },
    token: TOKEN,
    ...options.environment,
  }
  const { value } = forgejoReleases(environment)
  return { ...server, releases: value as Releases, files: (id) => files.get(id) ?? [] }
}
