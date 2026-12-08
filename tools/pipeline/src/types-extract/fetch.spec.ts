import type { FetchText } from './fetch'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { createFetch, rawFileUrl, readRemoteFile } from './fetch'

/** A repository on a host that serves the bytes of its files. */
const NX = repositoryAt('https://github.com/nrwl/nx') as NonNullable<ReturnType<typeof repositoryAt>>

/** A repository on a host whose scheme writes no address of a file's bytes. */
const ELSEWHERE = repositoryAt('https://dev.azure.com/o/p/_git/r') as NonNullable<ReturnType<typeof repositoryAt>>

/**
 * A fetcher answering from a table of URLs.
 *
 * @param answers - URL to status and body
 * @returns A fetcher answering from the table, 404 for anything else
 */
function fetcherOf(answers: Record<string, { status: number; text: string }>): FetchText {
  return async (url) => answers[url] ?? { status: 404, text: 'not found' }
}

describe('rawFileUrl', () => {
  it("writes the address of a file's bytes at a commit, as the host serves them", () => {
    expect(rawFileUrl(NX, 'abc', 'packages/nx/src/a.ts')).toBe('https://raw.githubusercontent.com/nrwl/nx/abc/packages/nx/src/a.ts')
  })

  it("refuses a host that serves no file's bytes at an address", () => {
    expect(() => rawFileUrl(ELSEWHERE, 'abc', 'a.ts')).toThrow(
      "https://dev.azure.com/o/p/_git/r: the host serves no file's bytes at an address"
    )
  })
})

describe('readRemoteFile', () => {
  it('answers the file text', async () => {
    const fetchText = fetcherOf({ [rawFileUrl(NX, 'abc', 'a.ts')]: { status: 200, text: 'export type A = 1' } })
    expect(await readRemoteFile(fetchText, NX, 'abc', 'a.ts')).toBe('export type A = 1')
  })

  it('answers null for a missing file', async () => {
    expect(await readRemoteFile(fetcherOf({}), NX, 'abc', 'a.ts')).toBeNull()
  })

  it('throws on any other status', async () => {
    const fetchText = fetcherOf({ [rawFileUrl(NX, 'abc', 'a.ts')]: { status: 500, text: 'boom' } })
    await expect(readRemoteFile(fetchText, NX, 'abc', 'a.ts')).rejects.toThrow(
      'GET https://raw.githubusercontent.com/nrwl/nx/abc/a.ts answered 500'
    )
  })
})

describe('createFetch', () => {
  it('answers with the status and the body', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('body', { status: 200 }))
    try {
      expect(await createFetch()('https://x')).toEqual({ status: 200, text: 'body' })
    } finally {
      fetchSpy.mockRestore()
    }
  })

  it('names the tool to the host it reads', async () => {
    const fetchSpy = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('body', { status: 200 }))
    try {
      await createFetch()('https://x')
      expect(fetchSpy).toHaveBeenCalledWith('https://x', { headers: { 'user-agent': 'hyperfrontend-types-extract' } })
    } finally {
      fetchSpy.mockRestore()
    }
  })
})
