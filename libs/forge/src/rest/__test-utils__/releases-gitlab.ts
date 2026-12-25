/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostEnvironment } from '../../host-environment'
import type { Releases } from '../../releases'
import type { HostRecord } from '../record'
import type { Loopback, ReceivedRequest, SentAnswer } from './server'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { gitlabReleases } from '../../gitlab/releases'
import { GITLAB_LINK, GITLAB_NO_RELEASE, GITLAB_NO_TAG, GITLAB_RELEASE, GITLAB_TAG, GITLAB_TAKEN } from './recorded/releases-gitlab'
import { serveLoopback } from './server'
import { TOKEN } from './stand-in'

/** What a stand-in of GitLab's releases starts with, and where it departs from what GitLab does. */
export interface GitlabReleasesOptions {
  /** The tags it holds. `v1.0.0` when left out. */
  readonly tags?: readonly string[]
  /** The tags it holds a release of, each the recorded release with no link. */
  readonly released?: readonly string[]
  /** The links of every release it starts with, as GitLab lists them. */
  readonly links?: readonly HostRecord[]
  /** Whether another call removes each link just before the adapter's removal of it arrives, which then finds nothing. */
  readonly raced?: boolean
  /** Whether another call makes each link just before the adapter's creation of it arrives, which GitLab then refuses. */
  readonly contended?: boolean
  /** Answers a request in place of GitLab; undefined leaves it to GitLab. */
  readonly instead?: (request: ReceivedRequest) => SentAnswer | undefined
  /** What the adapter is handed beside the project and the token. */
  readonly environment?: Partial<HostEnvironment>
}

/** A GitLab on loopback that serves releases, and the adapter that speaks to it. */
export interface GitlabReleasesStandIn extends Loopback {
  /** The adapter. */
  readonly releases: Releases
  /** The links of a tag's release, as they are now. */
  readonly links: (tag: string) => readonly HostRecord[]
  /** The address of a file in the package registry, as the project's own address in the API gives it. */
  readonly fileAt: (version: string, name: string) => string
}

// note: The project's number, and where its routes are below the API's root: by its path, as the adapter asks, encoded whole.
const NUMBER = 278964
const PROJECT = '/api/v4/projects/acme%2Ftools%2Fapp'

// note: Where the links of a release are below it.
const LINKS = '/assets/links'

/**
 * Starts a GitLab on loopback that holds tags, releases, their links and a package registry, with the routes and the statuses GitLab's
 * documentation and source give.
 *
 * @param options - What it holds, and where it departs from GitLab.
 * @returns The server and the adapter that speaks to it.
 */
export async function gitlabReleasesStandIn(options: GitlabReleasesOptions = {}): Promise<GitlabReleasesStandIn> {
  const { tags = ['v1.0.0'], released = [] } = options
  const releases = createMap<string, HostRecord>()
  const links = createMap<string, HostRecord[]>()
  let next = 1
  const make = (tag: string, origin: string): HostRecord => {
    const record = { ...GITLAB_RELEASE, tag_name: tag, _links: { self: `${origin}/acme/tools/app/-/releases/${tag}` } }
    releases.set(tag, record)
    links.set(tag, [...(options.links ?? [])])
    return record
  }
  const tagIn = (urlPath: string, below: string): string => decodeURIComponent(urlPath.slice(below.length).split('/', 1)[0] as string)

  const linksOf = (request: ReceivedRequest, held: HostRecord[], id: string): SentAnswer => {
    const { method } = request
    if (method === 'DELETE') {
      const at = held.findIndex((entry) => `${entry['id'] as number}` === id)
      if (at === -1) return { status: 404, body: GITLAB_NO_RELEASE }
      const [removed] = held.splice(at, 1)
      return options.raced === true ? { status: 404, body: GITLAB_NO_RELEASE } : { status: 200, body: removed }
    }
    const { name, url } = request.body ?? {}
    if (held.some((entry) => entry['name'] === name || entry['url'] === url)) {
      return { status: 400, body: { message: { name: ['has already been taken'] } } }
    }
    const made = { ...GITLAB_LINK, id: 1000 + next, name, url, link_type: request.body?.['link_type'], direct_asset_url: undefined }
    next += 1
    held.unshift(made)
    return options.contended === true
      ? { status: 400, body: { message: { name: ['has already been taken'] } } }
      : { status: 201, body: made }
  }

  const answer = (request: ReceivedRequest, origin: string): SentAnswer => {
    const { method, urlPath } = request
    if (method === 'GET' && urlPath === PROJECT) {
      // how: GitLab answers a project's own address in the API by its number, to a token that may see the project
      return {
        status: 200,
        body: { id: NUMBER, path_with_namespace: 'acme/tools/app', _links: { self: `${origin}/api/v4/projects/${NUMBER}` } },
      }
    }
    if (method === 'GET' && urlPath.startsWith(`${PROJECT}/repository/tags/`)) {
      const tag = tagIn(urlPath, `${PROJECT}/repository/tags/`)
      return tags.includes(tag) ? { status: 200, body: { ...GITLAB_TAG, name: tag } } : { status: 404, body: GITLAB_NO_TAG }
    }
    if (method === 'POST' && urlPath === `${PROJECT}/releases`) {
      const tag = String(request.body?.['tag_name'])
      return releases.has(tag) ? { status: 409, body: GITLAB_TAKEN } : { status: 201, body: make(tag, origin) }
    }
    if (method === 'PUT' && urlPath.startsWith(`${PROJECT}/packages/generic/`)) {
      return { status: 201, body: { message: '201 Created' } }
    }
    if (urlPath.startsWith(`${PROJECT}/releases/`)) {
      const tag = tagIn(urlPath, `${PROJECT}/releases/`)
      const found = releases.get(tag)
      // how: the links of a release are at `assets/links` below it, and one of them a segment further
      const [, below] = urlPath.split(LINKS)
      if (found === undefined) return { status: 404, body: GITLAB_NO_RELEASE }
      // how: GitLab writes the links of a release in the release itself, every one of them
      const whole = { ...found, assets: { count: (links.get(tag) as HostRecord[]).length, links: links.get(tag) } }
      return below === undefined ? { status: 200, body: whole } : linksOf(request, links.get(tag) as HostRecord[], below.slice(1))
    }
    return { status: 404, body: GITLAB_NO_RELEASE }
  }

  const server = await serveLoopback((request, origin) => options.instead?.(request) ?? answer(request, origin))
  for (const tag of released) make(tag, server.origin)
  const environment: HostEnvironment = {
    repository: {
      host: { kind: 'gitlab', origin: server.origin, numbering: 'shared' },
      path: 'acme/tools/app',
      base: `${server.origin}/acme/tools/app`,
    },
    token: TOKEN,
    ...options.environment,
  }
  const { value } = gitlabReleases(environment)
  return {
    ...server,
    releases: value as Releases,
    links: (tag) => links.get(tag) ?? [],
    fileAt: (version, name) => `${server.origin}/api/v4/projects/${NUMBER}/packages/generic/release-assets/${version}/${name}`,
  }
}
