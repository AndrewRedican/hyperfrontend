import type { ReleaseAsset } from '@hyperfrontend/forge'
import type { FetchInit, FetchResponse } from './api'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { githubHeaders } from './api'
import { githubReleases } from './releases'

/** The environment of a job that may write releases. */
const ENV = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }

/**
 * A response.
 *
 * @param status - The status code
 * @param body - What it carries
 * @returns The response
 */
function respond(status: number, body: unknown): FetchResponse {
  return { ok: status < 300, status, text: async () => stringify(body) }
}

describe('githubReleases', () => {
  it('answers why there are none without the token or the repository', () => {
    expect(githubReleases({ GITHUB_TOKEN: 't' }, async () => respond(200, {}))).toEqual({
      value: null,
      reason: 'no GitHub token or repository',
    })
  })

  it('finds a release by its tag', async () => {
    const asked: string[] = []
    const releases = githubReleases(ENV, async (url) => (asked.push(url), respond(200, { html_url: 'https://host/release' }))).value
    expect({ found: await releases?.find('lib-a@1.0.0'), asked }).toEqual({
      found: { tag: 'lib-a@1.0.0', url: 'https://host/release' },
      asked: ['https://api.github.com/repos/o/r/releases/tags/lib-a%401.0.0'],
    })
  })

  it('finds none for a tag without a release', async () => {
    expect(await githubReleases(ENV, async () => respond(404, {})).value?.find('lib-a@1.0.0')).toBeNull()
  })

  it('rejects a lookup the host refuses', async () => {
    await expect(githubReleases(ENV, async () => respond(500, {})).value?.find('lib-a@1.0.0')).rejects.toThrow('answered 500')
  })

  it('creates a release with its notes, published at once', async () => {
    const sent: FetchInit[] = []
    const releases = githubReleases(
      { ...ENV, GITHUB_API_URL: 'https://api.example' },
      async (_url, init) => (sent.push(init), respond(201, { html_url: 7 }))
    ).value
    const created = await releases?.create({ tag: 'lib-a@1.0.0', title: 'lib-a v1.0.0', notes: 'notes', prerelease: true })
    expect({ created, method: sent[0]?.method, body: parse((sent[0]?.body as string | undefined) ?? '') }).toEqual({
      created: { tag: 'lib-a@1.0.0', url: '' },
      method: 'POST',
      body: { tag_name: 'lib-a@1.0.0', name: 'lib-a v1.0.0', body: 'notes', draft: false, prerelease: true },
    })
  })

  it('rejects a creation the host refuses', async () => {
    const releases = githubReleases(ENV, async () => respond(422, {})).value
    await expect(releases?.create({ tag: 'lib-a@1.0.0', title: 't', notes: '', prerelease: false })).rejects.toThrow('answered 422')
  })
})

describe('githubReleases attach', () => {
  /** The bytes of the file of the cases. */
  const BYTES = new Uint8Array([1, 2, 3])

  /** A file of three bytes. */
  const ASSET: ReleaseAsset = {
    name: 'hf-build linux x64',
    contentType: 'application/octet-stream',
    size: 3,
    content: async function* () {
      yield BYTES
    },
  }

  /** The release of the cases, as GitHub answers it. */
  const RELEASE = {
    html_url: 'https://host/release',
    upload_url: 'https://uploads.example/repos/o/r/releases/9/assets{?name,label}',
    assets: [
      { id: 31, name: 'other' },
      { id: 32, name: 'hf-build linux x64' },
    ],
  }

  /** A request seen, as far as the cases read it. */
  interface Seen {
    /** The method. */
    readonly method: string
    /** The address. */
    readonly url: string
    /** The headers of an upload. */
    readonly headers?: Readonly<Record<string, string>>
    /** The body of an upload. */
    readonly body?: unknown
    /** The duplex of an upload. */
    readonly duplex?: string
  }

  /** The statuses the removal and the upload are answered with. */
  interface Statuses {
    /** The removal's. */
    readonly remove?: number
    /** The upload's. */
    readonly upload?: number
  }

  /**
   * Attaches the file of the cases to a release GitHub answers with, recording every request.
   *
   * @param release - What the lookup of the tag answers, or the status of a lookup that fails
   * @param statuses - The statuses of the removal and the upload
   * @returns The requests seen, in order
   */
  async function attached(release: unknown, statuses: Statuses = {}): Promise<Seen[]> {
    const seen: Seen[] = []
    const releases = githubReleases(ENV, async (url, init) => {
      const method = init.method ?? 'GET'
      if (method === 'GET') {
        seen.push({ method, url })
        return typeof release === 'number' ? respond(release, {}) : respond(200, release)
      }
      if (method === 'DELETE') {
        seen.push({ method, url })
        return respond(statuses.remove ?? 204, {})
      }
      seen.push({ method, url, headers: init.headers, body: init.body, duplex: init.duplex })
      return respond(statuses.upload ?? 201, {})
    }).value
    await releases?.attach?.('lib-builder@1.2.0', ASSET)
    return seen
  }

  it('finds the release by its tag, removes the file of the same name, and uploads to the address the release names', async () => {
    const seen = await attached(RELEASE)
    expect(seen.map(({ method, url }) => `${method} ${url}`)).toEqual([
      'GET https://api.github.com/repos/o/r/releases/tags/lib-builder%401.2.0',
      'DELETE https://api.github.com/repos/o/r/releases/assets/32',
      'POST https://uploads.example/repos/o/r/releases/9/assets?name=hf-build%20linux%20x64',
    ])
  })

  it('uploads the bytes as a stream with their media type and exact length', async () => {
    const upload = (await attached(RELEASE)).at(-1) as Seen
    const chunks: Uint8Array[] = []
    for await (const chunk of upload.body as AsyncIterable<Uint8Array>) chunks.push(chunk)
    expect({ headers: upload.headers, duplex: upload.duplex, chunks }).toEqual({
      headers: { ...githubHeaders('t'), 'content-type': 'application/octet-stream', 'content-length': '3' },
      duplex: 'half',
      chunks: [BYTES],
    })
  })

  it('removes nothing from a release that holds no file of the name', async () => {
    const seen = await attached({ upload_url: RELEASE.upload_url })
    expect(seen.map(({ method }) => method)).toEqual(['GET', 'POST'])
  })

  it('uploads to an address that ends in no template as it is named', async () => {
    const seen = await attached({ upload_url: 'https://uploads.example/assets' })
    expect(seen.at(-1)?.url).toBe('https://uploads.example/assets?name=hf-build%20linux%20x64')
  })

  it('rejects as refused, naming the tag, where the tag has no release', async () => {
    await expect(attached(404)).rejects.toEqual(expect.objectContaining({ kind: 'refused', detail: 'lib-builder@1.2.0' }))
  })

  it('rejects a lookup the host fails', async () => {
    await expect(attached(500)).rejects.toThrow('answered 500')
  })

  it('rejects where the release names no address to upload to', async () => {
    await expect(attached({ assets: [] })).rejects.toThrow('the release names no address to upload its files to')
  })

  it('uploads all the same where the file of the same name is gone before it is removed', async () => {
    const seen = await attached(RELEASE, { remove: 404 })
    expect(seen.map(({ method }) => method)).toEqual(['GET', 'DELETE', 'POST'])
  })

  it('removes no file the release names without an id', async () => {
    const seen = await attached({ upload_url: RELEASE.upload_url, assets: [{ name: 'hf-build linux x64' }] })
    expect(seen.map(({ method }) => method)).toEqual(['GET', 'POST'])
  })

  it('rejects a removal the host refuses', async () => {
    await expect(attached(RELEASE, { remove: 403 })).rejects.toThrow(
      'DELETE https://api.github.com/repos/o/r/releases/assets/32 answered 403'
    )
  })

  it('rejects an upload the host refuses', async () => {
    await expect(attached(RELEASE, { upload: 422 })).rejects.toThrow('answered 422')
  })
})
