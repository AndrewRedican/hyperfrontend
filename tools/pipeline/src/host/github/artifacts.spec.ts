import type { FetchInit } from './api'
import type { BinaryResponse } from './artifacts'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createTextDecoder, createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { githubEarlierResults } from './artifacts'

/**
 * A response whose body is some JSON, or some bytes.
 *
 * @param status - The status code
 * @param body - What it carries
 * @returns The response
 */
function respond(status: number, body: unknown): BinaryResponse {
  const text = typeof body === 'string' ? body : stringify(body)
  return {
    ok: status < 300,
    status,
    text: async () => text,
    arrayBuffer: async () => createTextEncoder().encode(text).buffer as ArrayBuffer,
  }
}

/**
 * An archive stand-in: its bytes are the file's text, and it holds only `results-linux.json`.
 *
 * @param archive - The archive's bytes
 * @param file - The file asked for
 * @returns The text of the Linux results, else null
 */
function unzip(archive: Uint8Array, file: string): string | null {
  return file === 'results-linux.json' ? createTextDecoder().decode(archive) : null
}

describe('githubEarlierResults', () => {
  const directory = useTempDir({ prefix: 'github-artifacts-' })

  /**
   * The environment of a pull request's run, its event written to a file.
   *
   * @param extra - What else the environment holds
   * @returns The environment
   */
  function envOf(extra: Record<string, string> = {}): Record<string, string> {
    const event = join(directory.path, 'event.json')
    const side = { sha: 'a'.repeat(40), ref: 'feature/x', repo: { full_name: 'o/r' } }
    writeFileSync(event, stringify({ pull_request: { number: 7, head: side, base: { ...side, ref: 'main' }, labels: [] } }))
    return {
      GITHUB_TOKEN: 't',
      GITHUB_REPOSITORY: 'o/r',
      GITHUB_RUN_ID: '100',
      GITHUB_EVENT_PATH: event,
      GITHUB_WORKFLOW_REF: 'o/r/.github/workflows/ci-pr.yml@refs/pull/7/merge',
      ...extra,
    }
  }

  /** The runs of the branch: this run, one of another repository, then three earlier ones. */
  const RUNS = {
    workflow_runs: [
      { id: 100, head_repository: { full_name: 'o/r' } },
      { id: 99, head_repository: { full_name: 'fork/r' } },
      { id: 98, head_repository: { full_name: 'o/r' } },
      { id: 97, head_repository: null },
      { id: 96, head_repository: { full_name: 'o/r' } },
      { id: 95, head_repository: { full_name: 'o/r' } },
    ],
  }

  /**
   * A host whose runs 98 and 96 kept artifacts: 98 one that expired, 96 two attempts' results, the newest a success.
   *
   * @param asked - Receives every address asked
   * @returns The request function
   */
  function host(asked: string[]): (url: string, init: FetchInit) => Promise<BinaryResponse> {
    return async (url) => {
      asked.push(url)
      if (url.includes('/actions/workflows/ci-pr.yml/runs?branch=feature%2Fx&event=pull_request')) return respond(200, RUNS)
      if (url.includes('/runs/98/artifacts'))
        return respond(200, { artifacts: [{ id: 1, expired: true, created_at: '2026-12-01T00:00:00Z' }] })
      if (url.includes('/runs/96/artifacts'))
        return respond(200, {
          artifacts: [
            { id: 2, expired: false, created_at: '2026-12-01T00:00:00Z' },
            { id: 3, expired: false, created_at: '2026-12-02T00:00:00Z' },
            { id: 4, expired: false, created_at: '2026-11-30T00:00:00Z' },
          ],
        })
      if (url.endsWith('/actions/artifacts/3/zip')) return respond(200, { tested: { tree: 'b'.repeat(40) } })
      return respond(500, {})
    }
  }

  it("finds a leg's results in the newest earlier run of this repository that kept them unexpired, the newest attempt's", async () => {
    const asked: string[] = []
    const lookup = githubEarlierResults(envOf(), host(asked), unzip)
    expect(await lookup?.('linux')).toEqual({ run: '96', results: { tested: { tree: 'b'.repeat(40) } } })
  })

  it('lists the runs once for every leg', async () => {
    const asked: string[] = []
    const lookup = githubEarlierResults(envOf(), host(asked), unzip)
    await lookup?.('linux')
    await lookup?.('windows')
    expect(asked.filter((url) => url.includes('/workflows/')).length).toBe(1)
  })

  it('finds nothing for a leg whose archive holds no results file', async () => {
    expect(await githubEarlierResults(envOf(), host([]), unzip)?.('windows')).toBeNull()
  })

  it('rejects when the runs cannot be listed', async () => {
    const lookup = githubEarlierResults(envOf(), async () => respond(403, {}), unzip)
    await expect(lookup?.('linux')).rejects.toThrow('answered 403')
  })

  it.each([
    ['no token', { GITHUB_TOKEN: undefined }],
    ['no workflow reference', { GITHUB_WORKFLOW_REF: undefined }],
    ['a workflow reference that names no file', { GITHUB_WORKFLOW_REF: '@refs/pull/7/merge' }],
    ['no event', { GITHUB_EVENT_PATH: undefined }],
  ])('looks up nothing with %s', (_case, changed) => {
    const env = { ...envOf(), ...changed } as Record<string, string | undefined>
    expect(githubEarlierResults(env, async () => Promise.reject(createError('unused')), unzip)).toBeNull()
  })
})
