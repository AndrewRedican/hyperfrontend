import type { ReleaseAsset } from '../releases'
import type { HostRecord } from '../rest/record'
import { describe, expect, it } from '@hyperfrontend/testing'
import { GITHUB_RELEASE, GITHUB_TAGGED_COMMIT } from '../rest/__test-utils__/recorded/releases-github'
import { releasesStandIn } from '../rest/__test-utils__/releases'
import { TOKEN } from '../rest/__test-utils__/stand-in'
import { githubReleases } from './releases'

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
    contentType: 'application/octet-stream',
    size: BYTES.byteLength,
    content: async function* () {
      yield BYTES
    },
    ...over,
  }
}

/**
 * Builds a file GitHub holds on the first release.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @param state - Its state: `uploaded`, or `starter` for an upload that failed.
 * @returns The file as GitHub lists it.
 */
function held(id: number, name: string, state = 'uploaded'): HostRecord {
  return { id, name, state, size: 3, content_type: 'application/json' }
}

/** A release that cannot be made. */
const NEW = { tag: 'v1.0.0', title: 'v1.0.0', notes: '## Fixes', prerelease: false }

describe('githubReleases', () => {
  describe('the capability', () => {
    it('is absent without a token', () => {
      const repository = {
        host: { kind: 'github', origin: 'https://github.com', numbering: 'shared' as const },
        path: 'acme/app',
        base: 'https://github.com/acme/app',
      }
      expect(githubReleases({ repository, token: null }).reason).toBe(
        'There is no token for https://github.com: GH_TOKEN or GITHUB_TOKEN holds one for github.com, or for the server GITHUB_SERVER_URL names.'
      )
    })

    describe('where no fetch is given', () => {
      // note: The global request of the runtime, put back after each case that stands in for one that cannot send a stream.
      const real = globalThis.Request

      /**
       * Answers the capability while the global request is a stand-in.
       *
       * @param request - What stands in for the global request.
       * @returns Whether the capability can attach a file.
       */
      function attachesWith(request: unknown): boolean {
        globalThis.Request = request as typeof Request
        try {
          const repository = {
            host: { kind: 'github', origin: 'https://github.com', numbering: 'shared' as const },
            path: 'acme/app',
            base: 'https://github.com/acme/app',
          }
          return githubReleases({ repository, token: TOKEN }).value?.attach !== null
        } finally {
          globalThis.Request = real
        }
      }

      it('attaches where the global fetch sends a stream', () => {
        expect(attachesWith(real)).toBe(true)
      })

      it('cannot attach where a request with a stream throws', () => {
        expect(
          attachesWith(function Throwing() {
            throw new TypeError('no stream')
          })
        ).toBe(false)
      })

      it('cannot attach where a request never reads its duplex', () => {
        expect(
          attachesWith(function Blind() {
            return { headers: new Headers() }
          })
        ).toBe(false)
      })

      it('cannot attach where a request gives a stream a media type of its own, as one that sends it as text does', () => {
        expect(
          attachesWith(function Typed(_address: string, init: { readonly duplex?: string }) {
            void init.duplex
            return { headers: new Headers({ 'content-type': 'text/plain;charset=UTF-8' }) }
          })
        ).toBe(false)
      })

      it('attaches with a fetch of its own, whatever the global request does', () => {
        globalThis.Request = function Throwing() {
          throw new TypeError('no stream')
        } as unknown as typeof Request
        try {
          const repository = {
            host: { kind: 'github', origin: 'https://github.com', numbering: 'shared' as const },
            path: 'acme/app',
            base: 'https://github.com/acme/app',
          }
          expect(githubReleases({ repository, token: TOKEN, fetch: (address, init) => fetch(address, init) }).value?.attach).not.toBeNull()
        } finally {
          globalThis.Request = real
        }
      })
    })

    it('is absent without a repository, and says it is releases there are none of', () => {
      expect(githubReleases({ repository: null, token: TOKEN }).reason).toBe(
        'No repository was given, so GitHub has no releases to answer for.'
      )
    })
  })

  describe('find', () => {
    it("answers a tag's published release with the address of its page", async () => {
      const { releases, origin } = await releasesStandIn({ released: ['v1.0.0'] })
      expect(await releases.find('v1.0.0')).toEqual({ tag: 'v1.0.0', url: `${origin}/acme/app/releases/tag/v1.0.0` })
    })

    it('answers null for a tag without a published release', async () => {
      const { releases } = await releasesStandIn()
      expect(await releases.find('v1.0.0')).toBeNull()
    })

    it('answers null for a tag Git could not hold, without asking', async () => {
      const { releases, received } = await releasesStandIn()
      await releases.find('a..b')
      expect(received).toEqual([])
    })

    it.each([
      ['a slash', 'release/1.0', 'release%2F1.0'],
      ['percent signs that would read as dots', '%2e%2e/x', '%252e%252e%2Fx'],
      ['a hash and an at sign', 'lib#a@1.0', 'lib%23a%401.0'],
    ])('sends a tag that holds %s whole, as one part of the path', async (_what, tag, sent) => {
      const { releases, received } = await releasesStandIn()
      await releases.find(tag)
      expect(received[0]?.urlPath).toBe(`/api/v3/repos/acme/app/releases/tags/${sent}`)
    })

    it('rejects an answer whose page is no web address', async () => {
      const { releases } = await releasesStandIn({
        instead: () => ({ status: 200, body: { ...GITHUB_RELEASE, html_url: 'javascript:alert(1)' } }),
      })
      await expect(releases.find('v1.0.0')).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })
  })

  describe('create', () => {
    it('makes a published release at the commit the tag names, with no say in which release is the latest', async () => {
      const { releases, received } = await releasesStandIn()
      await releases.create({ ...NEW, prerelease: true })
      expect(received.find((request) => request.method === 'POST')?.body).toEqual({
        tag_name: 'v1.0.0',
        target_commitish: GITHUB_TAGGED_COMMIT,
        name: 'v1.0.0',
        body: '## Fixes',
        draft: false,
        prerelease: true,
      })
    })

    it('asks for the commit by the media type that answers its id alone', async () => {
      const { releases, received } = await releasesStandIn()
      await releases.create(NEW)
      expect(received[0]).toMatchObject({
        urlPath: '/api/v3/repos/acme/app/commits/refs/tags/v1.0.0',
        accept: 'application/vnd.github.sha',
      })
    })

    it('answers the release it made', async () => {
      const { releases, origin } = await releasesStandIn()
      expect(await releases.create(NEW)).toEqual({ tag: 'v1.0.0', url: `${origin}/acme/app/releases/tag/v1.0.0` })
    })

    it('refuses a tag GitHub finds no commit for', async () => {
      const { releases } = await releasesStandIn({ tags: [] })
      await expect(releases.create(NEW)).rejects.toMatchObject({ kind: 'refused', detail: 'no-tag' })
    })

    it('makes nothing for a tag GitHub finds no commit for', async () => {
      const { releases, received } = await releasesStandIn({ tags: [] })
      await releases.create(NEW).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET'])
    })

    it('refuses a tag Git could not hold, without asking', async () => {
      const { releases } = await releasesStandIn()
      await expect(releases.create({ ...NEW, tag: 'x.lock' })).rejects.toMatchObject({ kind: 'refused', detail: 'release-tag' })
    })

    it('rejects an answer for the commit that is no id', async () => {
      const { releases } = await releasesStandIn({
        instead: ({ urlPath }) => (urlPath.includes('/commits/') ? { status: 200, body: '<html>a proxy</html>' } : undefined),
      })
      await expect(releases.create(NEW)).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })

    it('answers the published release a tag has already, as it is', async () => {
      const { releases, origin } = await releasesStandIn({ released: ['v1.0.0'] })
      expect(await releases.create({ ...NEW, title: 'Another title' })).toEqual({
        tag: 'v1.0.0',
        url: `${origin}/acme/app/releases/tag/v1.0.0`,
      })
    })

    it("rejects with GitHub's sentence a creation it refuses where no published release holds the tag", async () => {
      const { releases } = await releasesStandIn({
        instead: ({ method }) =>
          method === 'POST' ? { status: 422, body: { message: 'Validation Failed', errors: [{ code: 'invalid' }] } } : undefined,
      })
      await expect(releases.create(NEW)).rejects.toThrow('GitHub answered 422 to POST /repos/acme/app/releases: Validation Failed')
    })

    it('looks for no release after a failure on GitHub side', async () => {
      const { releases, received } = await releasesStandIn({
        instead: ({ method }) => (method === 'POST' ? { status: 500, body: {} } : undefined),
      })
      await releases.create(NEW).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET', 'POST'])
    })
  })

  describe('attach', () => {
    it('sends the file to the upload root, with its name, its type, its length and its bytes', async () => {
      const { releases, received } = await releasesStandIn({ released: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file())
      expect(received.filter((request) => request.method === 'POST').map((request) => ({ ...request, bytes: [...request.bytes] }))).toEqual(
        [
          expect.objectContaining({
            urlPath: '/api/uploads/repos/acme/app/releases/1/assets',
            query: { name: 'manifest.json' },
            contentType: 'application/octet-stream',
            contentLength: '3',
            bytes: [1, 2, 3],
          }),
        ]
      )
    })

    it('removes every file of the same name first, an upload that failed included, and keeps the others', async () => {
      const files = [held(11, 'manifest.json'), held(12, 'other.txt'), held(13, 'manifest.json', 'starter')]
      const stand = await releasesStandIn({ released: ['v1.0.0'], files })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.files(1).map((record) => record['name'])).toEqual(['other.txt', 'manifest.json'])
    })

    it('removes before it sends', async () => {
      const { releases, received } = await releasesStandIn({ released: ['v1.0.0'], files: [held(11, 'manifest.json')] })
      await releases.attach?.('v1.0.0', file())
      expect(received.map((request) => request.method)).toEqual(['GET', 'GET', 'DELETE', 'POST'])
    })

    it('reads every page of the files', async () => {
      const files = [held(11, 'a.txt'), held(12, 'b.txt'), held(13, 'manifest.json')]
      const stand = await releasesStandIn({ released: ['v1.0.0'], files, pageLength: 1 })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.files(1).map((record) => record['id'])).not.toContain(13)
    })

    it('counts a file another call removed first as removed, and sends the file', async () => {
      const { releases, received, files } = await releasesStandIn({ released: ['v1.0.0'], files: [held(11, 'manifest.json')], raced: true })
      const attached = await releases.attach?.('v1.0.0', file()).then(() => 'sent')
      expect({ attached, methods: received.map((request) => request.method), names: files(1).map((held) => held['name']) }).toEqual({
        attached: 'sent',
        methods: ['GET', 'GET', 'DELETE', 'POST'],
        names: ['manifest.json'],
      })
    })

    it('refuses a tag without a published release', async () => {
      const { releases } = await releasesStandIn()
      await expect(releases.attach?.('v1.0.0', file())).rejects.toMatchObject({ kind: 'refused', detail: 'no-release' })
    })

    it('refuses an immutable release before anything is removed', async () => {
      const { releases, received } = await releasesStandIn({ released: ['v1.0.0'], immutable: true, files: [held(11, 'manifest.json')] })
      await releases.attach?.('v1.0.0', file()).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET'])
    })

    it('refuses an immutable release as such', async () => {
      const { releases } = await releasesStandIn({ released: ['v1.0.0'], immutable: true })
      await expect(releases.attach?.('v1.0.0', file())).rejects.toMatchObject({ kind: 'refused', detail: 'immutable-release' })
    })

    it('refuses a tag Git could not hold', async () => {
      const { releases } = await releasesStandIn()
      await expect(releases.attach?.('/v1', file())).rejects.toMatchObject({ kind: 'refused', detail: 'release-tag' })
    })

    it.each([
      ['a name that starts with a dot', { name: '.hidden' }],
      ['a name that ends with a dot', { name: 'notes.' }],
      ['a name with a space', { name: 'hf build' }],
      ['a name with a letter no ASCII has', { name: 'résumé.txt' }],
      ['a name of 256 characters', { name: 'a'.repeat(256) }],
      ['an empty name', { name: '' }],
      ['a media type without a subtype', { contentType: 'json' }],
      ['a media type that ends a line', { contentType: 'application/json\nx-injected: 1' }],
      ['a size below zero', { size: -1 }],
      ['a size that is no whole number', { size: 1.5 }],
      ['a size of 2 GiB', { size: 2 ** 31 }],
    ])('refuses, without asking, a file with %s', async (_what, over) => {
      const { releases, received } = await releasesStandIn({ released: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file(over)).catch(() => null)
      expect(received).toEqual([])
    })

    it('refuses such a file as a fault of the file', async () => {
      const { releases } = await releasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file({ name: 'a b' }))).rejects.toMatchObject({ kind: 'refused', detail: 'release-asset' })
    })

    it.each([
      ['a name of one character', { name: 'a' }],
      ['a name of 255 characters', { name: 'a'.repeat(255) }],
      ['a media type with parameters', { contentType: 'text/plain; charset=utf-8' }],
    ])('takes a file with %s', async (_what, over) => {
      const { releases } = await releasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file(over))).resolves.toBeUndefined()
    })

    it('refuses content that gives more bytes than its size', async () => {
      const { releases } = await releasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file({ size: 2 }))).rejects.toMatchObject({ kind: 'refused', detail: 'asset-size' })
    })

    it('refuses content that gives fewer bytes than its size', async () => {
      const { releases } = await releasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file({ size: 4 }))).rejects.toMatchObject({ kind: 'refused', detail: 'asset-size' })
    })

    it('rejects content that fails, without quoting it', async () => {
      const content = async function* (): AsyncGenerator<Uint8Array> {
        yield BYTES
        throw new Error('a secret path')
      }
      const { releases } = await releasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file({ size: 6, content }))).rejects.toMatchObject({
        kind: 'unavailable',
        detail: 'asset-content',
        message: "The file's content failed while it was sent.",
      })
    })

    it('sends the file again from its start where GitHub redirects the upload on its own origin', async () => {
      let redirected = false
      const stand = await releasesStandIn({
        released: ['v1.0.0'],
        instead: ({ method, urlPath, query }) => {
          if (method !== 'POST' || !urlPath.startsWith('/api/uploads/') || redirected) return undefined
          redirected = true
          return { status: 307, headers: { location: `${urlPath}?name=${query['name'] ?? ''}` } }
        },
      })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.received.filter((request) => request.method === 'POST').map((request) => [...request.bytes])).toEqual([
        [1, 2, 3],
        [1, 2, 3],
      ])
    })
  })
})
