import type { BinaryFetch, BinaryResponse } from './artifacts'
import { createHash } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { archiveOf } from './__test-utils__/archive'
import { RECORDED_ARTIFACT, RECORDED_ID, RECORDED_LISTING, RECORDED_RUN } from './__test-utils__/recorded-artifacts'
import { githubArtifactFile } from './artifacts'

const ENV = { GITHUB_TOKEN: 't0k', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: RECORDED_RUN }

const LISTING_URL = `https://api.github.com/repos/o/r/actions/runs/${RECORDED_RUN}/artifacts?name=${RECORDED_ARTIFACT}&per_page=100`

/** The archive a leg uploads: its results beside the logs of its tasks. */
const ARCHIVE = archiveOf([
  { name: 'logs/lib-forge__test.log', data: 'not ok\n' },
  { name: 'results-windows.json', data: '{"environment":"windows"}' },
])

/**
 * Answers with a body.
 *
 * @param body - The body, as text or as bytes
 * @param status - The status code
 * @returns The response
 */
function answer(body: string | Buffer, status = 200): BinaryResponse {
  const bytes = Buffer.from(body)
  return {
    ok: status < 300,
    status,
    text: async () => bytes.toString('utf8'),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  }
}

/**
 * The listing the host recorded, with the digest of an archive in place of the recorded one.
 *
 * @param archive - The archive the download answers with
 * @param changes - What the listed artifact holds differently
 * @returns The listing as the host words it
 */
function listingOf(archive: Buffer, changes: Record<string, unknown> = {}): string {
  const digest = `sha256:${createHash('sha256').update(archive).digest('hex')}`
  return stringify({ ...RECORDED_LISTING, artifacts: [{ ...RECORDED_LISTING.artifacts[0], digest, ...changes }] })
}

/**
 * A host that answers by url and remembers what it was asked.
 *
 * @param answers - The response of each url
 * @returns The request function and the urls it was asked for
 */
function hostOf(answers: Record<string, BinaryResponse>): { request: BinaryFetch; asked: string[]; headers: Record<string, string>[] } {
  const asked: string[] = []
  const headers: Record<string, string>[] = []
  return {
    asked,
    headers,
    request: async (url, init) => {
      asked.push(url)
      headers.push({ ...init.headers })
      return answers[url] ?? answer('', 404)
    },
  }
}

describe('githubArtifactFile', () => {
  it.each([
    ['token', { ...ENV, GITHUB_TOKEN: undefined }],
    ['repository', { ...ENV, GITHUB_REPOSITORY: undefined }],
    ['run id', { ...ENV, GITHUB_RUN_ID: undefined }],
  ])('is null without the %s', (_, env) => {
    expect(githubArtifactFile(env, hostOf({}).request)).toBeNull()
  })

  it('reads a file out of the artifact the run lists by name', async () => {
    const host = hostOf({
      [LISTING_URL]: answer(listingOf(ARCHIVE)),
      [`https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}/zip`]: answer(ARCHIVE),
    })
    const text = await githubArtifactFile(ENV, host.request)?.(RECORDED_ARTIFACT, 'results-windows.json')
    expect({ text, asked: host.asked, bearers: host.headers.map((sent) => sent['authorization']) }).toEqual({
      text: '{"environment":"windows"}',
      asked: [LISTING_URL, `https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}/zip`],
      bearers: ['Bearer t0k', 'Bearer t0k'],
    })
  })

  it('asks the host the environment names, with the name encoded', async () => {
    const host = hostOf({})
    const read = githubArtifactFile({ ...ENV, GITHUB_API_URL: 'https://ghe.test/api/v3' }, host.request)
    await read?.('results of windows', 'f').catch(() => undefined)
    expect(host.asked).toEqual([
      `https://ghe.test/api/v3/repos/o/r/actions/runs/${RECORDED_RUN}/artifacts?name=results%20of%20windows&per_page=100`,
    ])
  })

  it('lists the artifacts of an earlier run when one is named', async () => {
    const host = hostOf({})
    await githubArtifactFile(ENV, host.request, 41)?.(RECORDED_ARTIFACT, 'f').catch(() => undefined)
    expect(host.asked).toEqual([`https://api.github.com/repos/o/r/actions/runs/41/artifacts?name=${RECORDED_ARTIFACT}&per_page=100`])
  })

  it('takes the newest upload of a name a job run again uploaded twice', async () => {
    const later = archiveOf([{ name: 'results-windows.json', data: '{"attempt":2}' }])
    const [first] = RECORDED_LISTING.artifacts
    const listing = stringify({
      total_count: 3,
      artifacts: [
        first,
        { ...first, id: RECORDED_ID + 2, expired: true },
        { ...first, id: RECORDED_ID + 1, digest: `sha256:${createHash('sha256').update(later).digest('hex')}` },
      ],
    })
    const host = hostOf({
      [LISTING_URL]: answer(listing),
      [`https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID + 1}/zip`]: answer(later),
    })
    expect(await githubArtifactFile(ENV, host.request)?.(RECORDED_ARTIFACT, 'results-windows.json')).toBe('{"attempt":2}')
  })

  it.each([
    ['holds no digest', { digest: undefined }],
    ['holds a null digest', { digest: null }],
    ['holds a digest of another kind', { digest: 'sha512:00' }],
  ])('reads an artifact whose listing %s', async (_, changes) => {
    const host = hostOf({
      [LISTING_URL]: answer(listingOf(ARCHIVE, changes)),
      [`https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}/zip`]: answer(ARCHIVE),
    })
    expect(await githubArtifactFile(ENV, host.request)?.(RECORDED_ARTIFACT, 'logs/lib-forge__test.log')).toBe('not ok\n')
  })

  it('refuses bytes that are not the ones the host recorded', async () => {
    const host = hostOf({
      [LISTING_URL]: answer(stringify(RECORDED_LISTING)),
      [`https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}/zip`]: answer(ARCHIVE),
    })
    await expect(githubArtifactFile(ENV, host.request)?.(RECORDED_ARTIFACT, 'results-windows.json')).rejects.toThrow(
      'pipeline-results-windows arrived with another digest than the host keeps for it'
    )
  })

  it.each([
    ['lists no artifact of the name', stringify({ total_count: 0, artifacts: [] })],
    ['answers without a list', '{}'],
    ['lists only an expired artifact', listingOf(ARCHIVE, { expired: true })],
  ])('rejects when the run %s', async (_, listing) => {
    const host = hostOf({ [LISTING_URL]: answer(listing) })
    const read = githubArtifactFile(ENV, host.request) as NonNullable<ReturnType<typeof githubArtifactFile>>
    const rejection = await read(RECORDED_ARTIFACT, 'results-windows.json').then(
      () => null,
      (error: Error) => error.message
    )
    expect({ rejection, asked: host.asked }).toEqual({
      rejection: 'the run holds no artifact pipeline-results-windows',
      asked: [LISTING_URL],
    })
  })

  it('rejects when the artifact holds no such file', async () => {
    const host = hostOf({
      [LISTING_URL]: answer(listingOf(ARCHIVE)),
      [`https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}/zip`]: answer(ARCHIVE),
    })
    await expect(githubArtifactFile(ENV, host.request)?.(RECORDED_ARTIFACT, 'results-macos.json')).rejects.toThrow(
      'pipeline-results-windows holds no results-macos.json'
    )
  })

  it('rejects with what the host answered the listing', async () => {
    const host = hostOf({ [LISTING_URL]: answer('', 403) })
    await expect(githubArtifactFile(ENV, host.request)?.(RECORDED_ARTIFACT, 'results-windows.json')).rejects.toMatchObject({
      kind: 'refused',
      message: `GET ${LISTING_URL} answered 403`,
    })
  })

  it('rejects with what the host answered the download', async () => {
    const host = hostOf({ [LISTING_URL]: answer(listingOf(ARCHIVE)) })
    await expect(githubArtifactFile(ENV, host.request)?.(RECORDED_ARTIFACT, 'results-windows.json')).rejects.toMatchObject({
      message: `GET https://api.github.com/repos/o/r/actions/artifacts/${RECORDED_ID}/zip answered 404`,
    })
  })
})
