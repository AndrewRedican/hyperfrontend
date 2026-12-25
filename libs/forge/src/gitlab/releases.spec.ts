import type { ReleaseAsset } from '../releases'
import type { HostRecord } from '../rest/record'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GITLAB_LINK } from '../rest/__test-utils__/recorded/releases-gitlab'
import { gitlabReleasesStandIn } from '../rest/__test-utils__/releases-gitlab'
import { TOKEN } from '../rest/__test-utils__/stand-in'
import { gitlabReleases } from './releases'

// note: The bytes of the file of these specs.
const BYTES = new Uint8Array([1, 2, 3])

/**
 * Builds a file of these specs.
 *
 * @param over - What differs from three bytes called `manifest.json`.
 * @returns The name, media type, size and bytes of the file.
 */
function file(over: Partial<ReleaseAsset> = {}): ReleaseAsset {
  return {
    name: 'manifest.json',
    contentType: 'application/json',
    size: BYTES.byteLength,
    content: async function* () {
      yield BYTES
    },
    ...over,
  }
}

/**
 * Builds a link GitLab holds on a release.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param url - Where it leads.
 * @returns The link as GitLab lists it.
 */
function held(id: number, name: string, url: string): HostRecord {
  return { ...GITLAB_LINK, id, name, url }
}

/** A release of the tag every stand-in holds. */
const NEW = { tag: 'v1.0.0', title: 'v1.0.0', notes: '## Fixes', prerelease: false }

// note: A project on an instance no stand-in serves, for the cases that ask nothing.
const PROJECT = {
  host: { kind: 'gitlab', origin: 'https://gitlab.com', numbering: 'shared' as const },
  path: 'acme/tools/app',
  base: 'https://gitlab.com/acme/tools/app',
}

// note: Where the stand-in's project has its routes.
const BASE = '/api/v4/projects/acme%2Ftools%2Fapp'

describe('gitlabReleases', () => {
  describe('the capability', () => {
    it('is absent without a token', () => {
      expect(gitlabReleases({ repository: PROJECT, token: null }).reason).toBe(
        'There is no token for https://gitlab.com: GITLAB_TOKEN holds one for gitlab.com, or for the server CI_SERVER_URL names.'
      )
    })

    it('is absent without a project, and says it is releases there are none of', () => {
      expect(gitlabReleases({ repository: null, token: TOKEN }).reason).toBe(
        'No repository was given, so GitLab has no releases to answer for.'
      )
    })

    it('attaches with a fetch of its own', () => {
      expect(
        gitlabReleases({ repository: PROJECT, token: TOKEN, fetch: (address, init) => fetch(address, init) }).value?.attach
      ).not.toBeNull()
    })

    it('cannot attach where the global fetch sends no stream', () => {
      const real = globalThis.Request
      globalThis.Request = function Throwing() {
        throw new TypeError('no stream')
      } as unknown as typeof Request
      try {
        expect(gitlabReleases({ repository: PROJECT, token: TOKEN }).value?.attach).toBeNull()
      } finally {
        globalThis.Request = real
      }
    })
  })

  describe('find', () => {
    it("answers a tag's release with the address of its page", async () => {
      const { releases, origin } = await gitlabReleasesStandIn({ released: ['v1.0.0'] })
      expect(await releases.find('v1.0.0')).toEqual({ tag: 'v1.0.0', url: `${origin}/acme/tools/app/-/releases/v1.0.0` })
    })

    it('answers null for a tag without a release', async () => {
      const { releases } = await gitlabReleasesStandIn()
      expect(await releases.find('v1.0.0')).toBeNull()
    })

    it('answers null for a tag Git could not hold, without asking', async () => {
      const { releases, received } = await gitlabReleasesStandIn()
      await releases.find('a..b')
      expect(received).toEqual([])
    })

    it('sends a tag whole, its slash and its at sign encoded', async () => {
      const { releases, received } = await gitlabReleasesStandIn()
      await releases.find('release/app@1.0.0')
      expect(received[0]?.urlPath).toBe(`${BASE}/releases/release%2Fapp%401.0.0`)
    })

    it('rejects an answer that names no page', async () => {
      const { releases } = await gitlabReleasesStandIn({ instead: () => ({ status: 200, body: { tag_name: 'v1.0.0', _links: {} } }) })
      await expect(releases.find('v1.0.0')).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })
  })

  describe('create', () => {
    it('makes the release of the tag as it is, with no ref a tag could be made from and no prerelease mark', async () => {
      const { releases, received } = await gitlabReleasesStandIn()
      await releases.create({ ...NEW, prerelease: true })
      expect(received.find((request) => request.method === 'POST')?.body).toEqual({
        tag_name: 'v1.0.0',
        name: 'v1.0.0',
        description: '## Fixes',
      })
    })

    it('asks for the tag first', async () => {
      const { releases, received } = await gitlabReleasesStandIn()
      await releases.create(NEW)
      expect(received[0]).toMatchObject({ method: 'GET', urlPath: `${BASE}/repository/tags/v1.0.0` })
    })

    it('answers the release it made', async () => {
      const { releases, origin } = await gitlabReleasesStandIn()
      expect(await releases.create(NEW)).toEqual({ tag: 'v1.0.0', url: `${origin}/acme/tools/app/-/releases/v1.0.0` })
    })

    it('refuses a tag GitLab does not hold', async () => {
      const { releases } = await gitlabReleasesStandIn({ tags: [] })
      await expect(releases.create(NEW)).rejects.toMatchObject({ kind: 'refused', detail: 'no-tag' })
    })

    it('makes nothing for a tag GitLab does not hold', async () => {
      const { releases, received } = await gitlabReleasesStandIn({ tags: [] })
      await releases.create(NEW).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET'])
    })

    it('refuses a tag Git could not hold, without asking', async () => {
      const { releases } = await gitlabReleasesStandIn()
      await expect(releases.create({ ...NEW, tag: 'x.lock' })).rejects.toMatchObject({ kind: 'refused', detail: 'release-tag' })
    })

    it('answers the release a tag has already, as it is', async () => {
      const { releases, origin } = await gitlabReleasesStandIn({ released: ['v1.0.0'] })
      expect(await releases.create({ ...NEW, title: 'Another title' })).toEqual({
        tag: 'v1.0.0',
        url: `${origin}/acme/tools/app/-/releases/v1.0.0`,
      })
    })

    it("rejects with GitLab's sentence a conflict where no release holds the tag", async () => {
      const { releases } = await gitlabReleasesStandIn({
        instead: ({ method }) => (method === 'POST' ? { status: 409, body: { message: 'Release already exists' } } : undefined),
      })
      await expect(releases.create(NEW)).rejects.toThrow(
        'GitLab answered 409 to POST /projects/acme%2Ftools%2Fapp/releases: Release already exists'
      )
    })

    it('answers the release another call made at the same moment, which GitLab refuses as invalid', async () => {
      const { releases, origin } = await gitlabReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ method }) => (method === 'POST' ? { status: 400, body: { message: 'Tag has already been taken' } } : undefined),
      })
      expect(await releases.create(NEW)).toEqual({ tag: 'v1.0.0', url: `${origin}/acme/tools/app/-/releases/v1.0.0` })
    })

    it("rejects with GitLab's sentence a protected tag the token may not create", async () => {
      const message = 'You are not allowed to create this tag as it is protected.'
      const { releases } = await gitlabReleasesStandIn({
        instead: ({ method }) => (method === 'POST' ? { status: 403, body: { message } } : undefined),
      })
      await expect(releases.create(NEW)).rejects.toThrow(`GitLab answered 403 to POST /projects/acme%2Ftools%2Fapp/releases: ${message}`)
    })
  })

  describe('attach', () => {
    it("publishes the file to the project's package registry, under the tag as a version, as bytes of no type", async () => {
      const { releases, received } = await gitlabReleasesStandIn({ released: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file())
      expect(received.filter((request) => request.method === 'PUT').map((request) => ({ ...request, bytes: [...request.bytes] }))).toEqual([
        expect.objectContaining({
          urlPath: `${BASE}/packages/generic/release-assets/v1.0.0/manifest.json`,
          contentType: 'application/octet-stream',
          contentLength: '3',
          bytes: [1, 2, 3],
        }),
      ])
    })

    it.each([
      ['a tag of letters, digits, dots and hyphens', 'v1.4.0-rc.1', 'v1.4.0-rc.1'],
      ['an at sign', 'app@1.4.0', 'app_401.4.0'],
      ['a slash', 'release/v1', 'release_2fv1'],
      ['an underscore, which marks a byte', 'a_b', 'a_5fb'],
      ['a plus sign', 'v1.0.0+build', 'v1.0.0_2bbuild'],
      ['a mark encoding leaves as it is', "it's(1)!", 'it_27s_281_29_21'],
      ['a letter no ASCII has, byte by byte', 'é', '_c3_a9'],
    ])('writes %s as a version', async (_what, tag, version) => {
      const { releases, received } = await gitlabReleasesStandIn({ tags: [tag], released: [tag] })
      await releases.attach?.(tag, file())
      expect(received.find((request) => request.method === 'PUT')?.urlPath).toBe(
        `${BASE}/packages/generic/release-assets/${version}/manifest.json`
      )
    })

    it("links the release to the file by the project's number, as a package", async () => {
      const stand = await gitlabReleasesStandIn({ released: ['v1.0.0'] })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.links('v1.0.0')).toEqual([
        expect.objectContaining({ name: 'manifest.json', url: stand.fileAt('v1.0.0', 'manifest.json'), link_type: 'package' }),
      ])
    })

    it('makes the link, which a token may be refused, before it publishes the file', async () => {
      const { releases, received } = await gitlabReleasesStandIn({ released: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file())
      expect(received.map((request) => request.method)).toEqual(['GET', 'GET', 'POST', 'PUT'])
    })

    it('publishes nothing where GitLab refuses the link', async () => {
      const { releases, received } = await gitlabReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ method }) => (method === 'POST' ? { status: 403, body: { message: '403 Forbidden' } } : undefined),
      })
      await releases.attach?.('v1.0.0', file()).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET', 'GET', 'POST'])
    })

    it('takes the link another call made at the same moment, and publishes the file', async () => {
      const { releases, received } = await gitlabReleasesStandIn({ released: ['v1.0.0'], contended: true })
      await releases.attach?.('v1.0.0', file())
      expect(received.map((request) => request.method)).toEqual(['GET', 'GET', 'POST', 'GET', 'PUT'])
    })

    it("rejects with GitLab's sentence a link it refuses where none of the name is there", async () => {
      const { releases } = await gitlabReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ method }) => (method === 'POST' ? { status: 400, body: { message: 'url is blocked' } } : undefined),
      })
      await expect(releases.attach?.('v1.0.0', file())).rejects.toThrow(
        'GitLab answered 400 to POST /projects/acme%2Ftools%2Fapp/releases/v1.0.0/assets/links: url is blocked'
      )
    })

    it("rejects with GitLab's sentence a link it refuses where the release is gone by then", async () => {
      let asked = 0
      const { releases } = await gitlabReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ method, urlPath }) => {
          if (method === 'POST') return { status: 400, body: { message: 'Release not found' } }
          if (!urlPath.endsWith('/releases/v1.0.0')) return undefined
          asked += 1
          return asked === 1 ? undefined : { status: 404, body: { message: '404 Not Found' } }
        },
      })
      await expect(releases.attach?.('v1.0.0', file())).rejects.toMatchObject({ kind: 'refused', detail: '400' })
    })

    it('sends nothing for a release that lists no links', async () => {
      const { releases, received } = await gitlabReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ urlPath }) =>
          urlPath.endsWith('/releases/v1.0.0')
            ? { status: 200, body: { tag_name: 'v1.0.0', _links: { self: 'https://gitlab.com/x' } } }
            : undefined,
      })
      await releases.attach?.('v1.0.0', file()).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET', 'GET'])
    })

    it('keeps the link a file of the same name has already, which GitLab answers the newest file for', async () => {
      const stand = await gitlabReleasesStandIn({ released: ['v1.0.0'] })
      await stand.releases.attach?.('v1.0.0', file())
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.received.slice(4).map((request) => request.method)).toEqual(['GET', 'GET', 'PUT'])
    })

    it('removes a link of the same name that leads elsewhere, and keeps the others', async () => {
      const links = [
        held(11, 'manifest.json', 'https://elsewhere.example/manifest.json'),
        held(12, 'other.txt', 'https://elsewhere.example/o'),
      ]
      const stand = await gitlabReleasesStandIn({ released: ['v1.0.0'], links })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.links('v1.0.0').map((link) => [link['name'], link['url']])).toEqual([
        ['manifest.json', stand.fileAt('v1.0.0', 'manifest.json')],
        ['other.txt', 'https://elsewhere.example/o'],
      ])
    })

    it('counts a link another call removed first as removed, and links the file', async () => {
      const links = [held(11, 'manifest.json', 'https://elsewhere.example/manifest.json')]
      const stand = await gitlabReleasesStandIn({ released: ['v1.0.0'], links, raced: true })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.links('v1.0.0')).toHaveLength(1)
    })

    it('refuses a tag without a release before anything is sent', async () => {
      const { releases, received } = await gitlabReleasesStandIn()
      await releases.attach?.('v1.0.0', file()).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET'])
    })

    it('refuses a tag without a release as such', async () => {
      const { releases } = await gitlabReleasesStandIn()
      await expect(releases.attach?.('v1.0.0', file())).rejects.toMatchObject({ kind: 'refused', detail: 'no-release' })
    })

    it('refuses a tag Git could not hold', async () => {
      const { releases } = await gitlabReleasesStandIn()
      await expect(releases.attach?.('/v1', file())).rejects.toMatchObject({ kind: 'refused', detail: 'release-tag' })
    })

    it('refuses, without asking, a file with a name GitLab would not keep', async () => {
      const { releases, received } = await gitlabReleasesStandIn({ released: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file({ name: 'hf build' })).catch(() => null)
      expect(received).toEqual([])
    })

    it('sends nothing where the project does not say its own address', async () => {
      const { releases, received } = await gitlabReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ urlPath }) => (urlPath === BASE ? { status: 200, body: { id: 278964 } } : undefined),
      })
      await releases.attach?.('v1.0.0', file()).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET', 'GET'])
    })

    it("rejects with GitLab's sentence a second file a group that refuses duplicates turns away", async () => {
      const { releases } = await gitlabReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ method }) => (method === 'PUT' ? { status: 400, body: { message: 'Duplicate package is not allowed' } } : undefined),
      })
      await expect(releases.attach?.('v1.0.0', file())).rejects.toThrow(
        'GitLab answered 400 to PUT /projects/acme%2Ftools%2Fapp/packages/generic/release-assets/v1.0.0/manifest.json: Duplicate package is not allowed'
      )
    })
  })
})
