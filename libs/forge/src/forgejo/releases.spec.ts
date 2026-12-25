import type { ReleaseAsset } from '../releases'
import type { HostRecord } from '../rest/record'
import { describe, expect, it } from '@hyperfrontend/testing'
import { FORGEJO_FILE, FORGEJO_TAG } from '../rest/__test-utils__/recorded/releases-forgejo'
import { forgejoReleasesStandIn } from '../rest/__test-utils__/releases-forgejo'
import { TOKEN } from '../rest/__test-utils__/stand-in'
import { forgejoReleases } from './releases'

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
 * Builds a file Forgejo holds on the first release.
 *
 * @param id - Its id.
 * @param name - Its name.
 * @returns The file as Forgejo lists it.
 */
function held(id: number, name: string): HostRecord {
  return { ...FORGEJO_FILE, id, name }
}

/** A release of the tag every stand-in holds. */
const NEW = { tag: 'v1.0.0', title: 'v1.0.0', notes: '## Fixes', prerelease: false }

// note: A repository on an instance no stand-in serves, for the cases that ask nothing.
const REPOSITORY = {
  host: { kind: 'forgejo', origin: 'https://codeberg.org', numbering: 'shared' as const },
  path: 'acme/app',
  base: 'https://codeberg.org/acme/app',
}

describe('forgejoReleases', () => {
  describe('the capability', () => {
    it('is absent without a token', () => {
      expect(forgejoReleases({ repository: REPOSITORY, token: null }).reason).toBe(
        'There is no token for https://codeberg.org: FORGEJO_TOKEN holds one for the server FORGEJO_SERVER_URL names.'
      )
    })

    it('is absent without a repository, and says it is releases there are none of', () => {
      expect(forgejoReleases({ repository: null, token: TOKEN }).reason).toBe(
        'No repository was given, so Forgejo has no releases to answer for.'
      )
    })

    it('attaches with a fetch of its own', () => {
      expect(
        forgejoReleases({ repository: REPOSITORY, token: TOKEN, fetch: (address, init) => fetch(address, init) }).value?.attach
      ).not.toBeNull()
    })

    it('cannot attach where the global fetch sends no stream', () => {
      const real = globalThis.Request
      globalThis.Request = function Throwing() {
        throw new TypeError('no stream')
      } as unknown as typeof Request
      try {
        expect(forgejoReleases({ repository: REPOSITORY, token: TOKEN }).value?.attach).toBeNull()
      } finally {
        globalThis.Request = real
      }
    })
  })

  describe('find', () => {
    it("answers a tag's published release with the address of its page", async () => {
      const { releases, origin } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      expect(await releases.find('v1.0.0')).toEqual({ tag: 'v1.0.0', url: `${origin}/acme/app/releases/tag/v1.0.0` })
    })

    it('answers null for a tag without a release', async () => {
      const { releases } = await forgejoReleasesStandIn()
      expect(await releases.find('v1.0.0')).toBeNull()
    })

    it('answers null for a draft, which Forgejo answers a token that may write', async () => {
      const { releases } = await forgejoReleasesStandIn({ drafts: ['v1.0.0'] })
      expect(await releases.find('v1.0.0')).toBeNull()
    })

    it('answers null for a tag that differs by case from the one whose release Forgejo answers', async () => {
      const { releases } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      expect(await releases.find('V1.0.0')).toBeNull()
    })

    it('answers null for a tag Git could not hold, without asking', async () => {
      const { releases, received } = await forgejoReleasesStandIn()
      await releases.find('a..b')
      expect(received).toEqual([])
    })

    it('sends a tag whole, its slash and its at sign encoded', async () => {
      const { releases, received } = await forgejoReleasesStandIn()
      await releases.find('release/app@1.0.0')
      expect(received[0]?.urlPath).toBe('/api/v1/repos/acme/app/releases/tags/release%2Fapp%401.0.0')
    })

    it('rejects an answer whose page is no web address', async () => {
      const { releases } = await forgejoReleasesStandIn({
        instead: () => ({ status: 200, body: { id: 1, tag_name: 'v1.0.0', draft: false, html_url: 'javascript:alert(1)' } }),
      })
      await expect(releases.find('v1.0.0')).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })
  })

  describe('create', () => {
    it('makes a published release at the commit the tag names, with its prerelease mark', async () => {
      const { releases, received } = await forgejoReleasesStandIn()
      await releases.create({ ...NEW, prerelease: true })
      expect(received.find((request) => request.method === 'POST')?.body).toEqual({
        tag_name: 'v1.0.0',
        target_commitish: (FORGEJO_TAG['commit'] as HostRecord)['sha'],
        name: 'v1.0.0',
        body: '## Fixes',
        draft: false,
        prerelease: true,
      })
    })

    it('asks for the tag first', async () => {
      const { releases, received } = await forgejoReleasesStandIn()
      await releases.create(NEW)
      expect(received[0]).toMatchObject({ method: 'GET', urlPath: '/api/v1/repos/acme/app/tags/v1.0.0' })
    })

    it('answers the release it made', async () => {
      const { releases, origin } = await forgejoReleasesStandIn()
      expect(await releases.create(NEW)).toEqual({ tag: 'v1.0.0', url: `${origin}/acme/app/releases/tag/v1.0.0` })
    })

    it('refuses a tag Forgejo does not hold', async () => {
      const { releases } = await forgejoReleasesStandIn({ tags: [] })
      await expect(releases.create(NEW)).rejects.toMatchObject({ kind: 'refused', detail: 'no-tag' })
    })

    it('makes nothing for a tag Forgejo does not hold, which it would make at the head of the default branch', async () => {
      const { releases, received } = await forgejoReleasesStandIn({ tags: [] })
      await releases.create(NEW).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET'])
    })

    it('refuses a tag Git could not hold, without asking', async () => {
      const { releases } = await forgejoReleasesStandIn()
      await expect(releases.create({ ...NEW, tag: 'x.lock' })).rejects.toMatchObject({ kind: 'refused', detail: 'release-tag' })
    })

    it('rejects an answer for the tag that names no commit', async () => {
      const { releases } = await forgejoReleasesStandIn({
        instead: ({ urlPath }) => (urlPath.includes('/tags/') ? { status: 200, body: { name: 'v1.0.0', commit: { sha: 7 } } } : undefined),
      })
      await expect(releases.create(NEW)).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })

    it('answers the published release a tag has already, as it is', async () => {
      const { releases, origin } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      expect(await releases.create({ ...NEW, title: 'Another title' })).toEqual({
        tag: 'v1.0.0',
        url: `${origin}/acme/app/releases/tag/v1.0.0`,
      })
    })

    it('refuses a tag a draft holds, and says so', async () => {
      const { releases } = await forgejoReleasesStandIn({ drafts: ['v1.0.0'] })
      await expect(releases.create(NEW)).rejects.toMatchObject({
        kind: 'refused',
        detail: 'draft-release',
        message: 'Forgejo holds a draft of the release of v1.0.0, and keeps one release per tag.',
      })
    })

    it('refuses a tag whose release Forgejo keeps under another case, and names the tag that holds it', async () => {
      const { releases } = await forgejoReleasesStandIn({ tags: ['v1.0.0', 'V1.0.0'], released: ['v1.0.0'] })
      await expect(releases.create({ ...NEW, tag: 'V1.0.0' })).rejects.toMatchObject({
        kind: 'refused',
        detail: 'release-tag-case',
        message: 'Forgejo holds a release of v1.0.0, and keeps one release for tags that differ by case alone.',
      })
    })

    it("rejects with Forgejo's sentence a conflict where no release holds the tag", async () => {
      const { releases } = await forgejoReleasesStandIn({
        instead: ({ method }) => (method === 'POST' ? { status: 409, body: { message: 'Release has no Tag' } } : undefined),
      })
      await expect(releases.create(NEW)).rejects.toThrow('Forgejo answered 409 to POST /repos/acme/app/releases: Release has no Tag')
    })

    it('looks for no release after a failure on Forgejo side', async () => {
      const { releases, received } = await forgejoReleasesStandIn({
        instead: ({ method }) => (method === 'POST' ? { status: 500, body: {} } : undefined),
      })
      await releases.create(NEW).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET', 'POST'])
    })
  })

  describe('attach', () => {
    it('sends the file to the release, with its name, its length and its bytes, as bytes of no type', async () => {
      const { releases, received } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file())
      expect(received.filter((request) => request.method === 'POST').map((request) => ({ ...request, bytes: [...request.bytes] }))).toEqual(
        [
          expect.objectContaining({
            urlPath: '/api/v1/repos/acme/app/releases/1/assets',
            query: { name: 'manifest.json' },
            contentType: 'application/octet-stream',
            contentLength: '3',
            bytes: [1, 2, 3],
          }),
        ]
      )
    })

    it('removes every file of the same name it held before, and keeps the others', async () => {
      const files = [held(11, 'manifest.json'), held(12, 'other.txt'), held(13, 'manifest.json')]
      const stand = await forgejoReleasesStandIn({ released: ['v1.0.0'], files })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.files(1).map((entry) => entry['name'])).toEqual(['other.txt', 'manifest.json'])
    })

    it('sends before it removes, since Forgejo lets two files share a name', async () => {
      const { releases, received } = await forgejoReleasesStandIn({ released: ['v1.0.0'], files: [held(11, 'manifest.json')] })
      await releases.attach?.('v1.0.0', file())
      expect(received.map((request) => request.method)).toEqual(['GET', 'POST', 'DELETE'])
    })

    it('removes nothing where the upload fails', async () => {
      const stand = await forgejoReleasesStandIn({
        released: ['v1.0.0'],
        files: [held(11, 'manifest.json')],
        instead: ({ method }) => (method === 'POST' ? { status: 413, body: { message: 'File is too large' } } : undefined),
      })
      await stand.releases.attach?.('v1.0.0', file()).catch(() => null)
      expect(stand.files(1).map((entry) => entry['id'])).toEqual([11])
    })

    it('leaves a link of the same name somebody added to the release', async () => {
      const stand = await forgejoReleasesStandIn({ released: ['v1.0.0'], files: [{ ...held(11, 'manifest.json'), type: 'external' }] })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.files(1).map((entry) => entry['type'])).toEqual(['external', 'attachment'])
    })

    it('refuses a tag that differs by case from the one whose release Forgejo answers', async () => {
      const { releases } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('V1.0.0', file())).rejects.toMatchObject({ kind: 'refused', detail: 'no-release' })
    })

    it('counts a file another call removed first as removed, and sends the file', async () => {
      const stand = await forgejoReleasesStandIn({ released: ['v1.0.0'], files: [held(11, 'manifest.json')], raced: true })
      await stand.releases.attach?.('v1.0.0', file())
      expect(stand.files(1)).toHaveLength(1)
    })

    it('refuses a tag without a release', async () => {
      const { releases } = await forgejoReleasesStandIn()
      await expect(releases.attach?.('v1.0.0', file())).rejects.toMatchObject({ kind: 'refused', detail: 'no-release' })
    })

    it('refuses a draft before anything is sent', async () => {
      const { releases, received } = await forgejoReleasesStandIn({ drafts: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file()).catch(() => null)
      expect(received.map((request) => request.method)).toEqual(['GET'])
    })

    it('refuses a draft as a tag with no published release', async () => {
      const { releases } = await forgejoReleasesStandIn({ drafts: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file())).rejects.toMatchObject({ kind: 'refused', detail: 'no-release' })
    })

    it('refuses a tag Git could not hold', async () => {
      const { releases } = await forgejoReleasesStandIn()
      await expect(releases.attach?.('/v1', file())).rejects.toMatchObject({ kind: 'refused', detail: 'release-tag' })
    })

    it.each([
      ['a name with a space', { name: 'hf build' }],
      ['a media type without a subtype', { contentType: 'json' }],
      ['a size below zero', { size: -1 }],
    ])('refuses, without asking, a file with %s', async (_what, over) => {
      const { releases, received } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      await releases.attach?.('v1.0.0', file(over)).catch(() => null)
      expect(received).toEqual([])
    })

    it('refuses such a file as a fault of the file, with no bound on its size', async () => {
      const { releases } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file({ name: 'a b' }))).rejects.toMatchObject({
        detail: 'release-asset',
        message:
          "A release's file has a name of at most 255 ASCII letters, digits, '.', '-' and '_' that neither starts nor ends with '.', a media type, and a size in whole bytes.",
      })
    })

    it('takes a size past the bound of another host, so the content is what falls short of it', async () => {
      const { releases } = await forgejoReleasesStandIn({ released: ['v1.0.0'] })
      await expect(releases.attach?.('v1.0.0', file({ size: 2 ** 31 }))).rejects.toMatchObject({ kind: 'refused', detail: 'asset-size' })
    })

    it('rejects a release whose files are no list', async () => {
      const { releases } = await forgejoReleasesStandIn({
        instead: ({ method }) => (method === 'GET' ? { status: 200, body: { id: 1, tag_name: 'v1.0.0', draft: false } } : undefined),
      })
      await expect(releases.attach?.('v1.0.0', file())).rejects.toMatchObject({ kind: 'unavailable', detail: 'unexpected-answer' })
    })

    it("rejects with Forgejo's sentence a file past its operator's bound", async () => {
      const { releases } = await forgejoReleasesStandIn({
        released: ['v1.0.0'],
        instead: ({ method }) => (method === 'POST' ? { status: 413, body: { message: 'File is too large' } } : undefined),
      })
      await expect(releases.attach?.('v1.0.0', file())).rejects.toThrow(
        'Forgejo answered 413 to POST /repos/acme/app/releases/1/assets: File is too large'
      )
    })
  })
})
