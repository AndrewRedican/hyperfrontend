import type { LiveSink } from '../../pipeline/checks'
import type { FetchInit, FetchLike, FetchResponse, GitHubEnvironment } from './api'
import { isForgeError } from '@hyperfrontend/forge'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { CHECK_ATTEMPTS, CHECK_TEXT_LIMIT, clip, externalIdOf, githubCheckRuns } from './check-runs'

/** What a check run shows, as the calls below take it. */
interface Output {
  /** The title. */
  readonly title: string
  /** The summary. */
  readonly summary: string
  /** The live state. */
  readonly text?: string
}

/** The four requests of a check run, each one show of the sink. */
interface Calls {
  /** Shows an item running for the first time. */
  create(name: string, commit: string): Promise<string>
  /** Shows an item running again. */
  update(id: number, output: Output): Promise<string>
  /** Shows an item ended after it ran. */
  complete(id: number, conclusion: 'success' | 'failure' | 'cancelled', output: Output): Promise<string>
  /** Shows an item ended the first time. */
  publish(name: string, commit: string, conclusion: 'success' | 'failure' | 'cancelled', output: Output): Promise<string>
}

/**
 * The requests of the sink of an environment, as shows.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @param wait - Waits before a retry
 * @returns The four requests, or null when there is no sink
 */
function githubChecks(env: GitHubEnvironment, request: FetchLike, wait?: (ms: number) => Promise<void>): Calls | null {
  const { value: sink } = githubCheckRuns(env, request, wait)
  if (sink === null) return null
  const shown = (output: Output): { title: string; body: string; text?: string } =>
    output.text === undefined
      ? { title: output.title, body: output.summary }
      : { title: output.title, body: output.summary, text: output.text }
  const show = (item: Parameters<LiveSink['show']>[0]): Promise<string> => sink.show(item)
  return {
    create: (name, commit) => show({ commit, name, state: 'running', title: name, body: '', url: null }),
    update: (id, output) => show({ commit: 'abc', name: 'n', state: 'running', url: null, handle: String(id), ...shown(output) }),
    complete: (id, conclusion, output) =>
      show({ commit: 'abc', name: 'n', state: conclusion, url: null, handle: String(id), ...shown(output) }),
    publish: (name, commit, conclusion, output) => show({ commit, name, state: conclusion, url: null, ...shown(output) }),
  }
}

/**
 * A response.
 *
 * @param status - The status code
 * @param body - What the response carries
 * @returns The response
 */
function respond(status: number, body: unknown): FetchResponse {
  return { ok: status < 300, status, text: async () => stringify(body) }
}

describe('githubCheckRuns', () => {
  it('answers why there is no sink without the token or the repository', () => {
    expect(githubCheckRuns({ GITHUB_TOKEN: 't' }, async () => respond(200, {}))).toEqual({
      value: null,
      reason: 'no GitHub token or repository',
    })
  })

  it('says how much an item may hold', () => {
    expect(githubCheckRuns({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => respond(200, {})).value?.textLimit).toBe(
      CHECK_TEXT_LIMIT
    )
  })

  it('creates a check run in progress on the head', async () => {
    const seen: [string, FetchInit][] = []
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async (url: string, init: FetchInit) => {
      seen.push([url, init])
      return respond(201, { id: 7 })
    })
    const id = await api?.create('lib-a (linux)', 'abc')
    const [url, init] = seen[0] as [string, FetchInit]
    expect({ id, url, method: init.method, body: parse(init.body ?? '') }).toEqual({
      id: '7',
      url: 'https://api.github.com/repos/o/r/check-runs',
      method: 'POST',
      body: expect.objectContaining({ name: 'lib-a (linux)', head_sha: 'abc', status: 'in_progress' }),
    })
  })

  it.each([
    [
      { GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: '3' },
      { create: '42/3', publish: '42/3' },
    ],
    [{ GITHUB_RUN_ID: '42' }, { create: '42/1', publish: '42/1' }],
    [{ GITHUB_RUN_ID: '' }, {}],
    [{}, {}],
  ])('files the check runs of %j under the run and attempt that wrote them', async (run, expected) => {
    const bodies: { external_id?: string }[] = []
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', ...run }, async (_url: string, init: FetchInit) => {
      bodies.push(parse(init.body ?? '') as { external_id?: string })
      return respond(201, { id: 7 })
    })
    await api?.create('lib-a (linux)', 'abc')
    await api?.publish('lib-a (linux)', 'abc', 'success', { title: 'done', summary: 'table' })
    const [created, published] = bodies as [{ external_id?: string }, { external_id?: string }]
    const seen: { create?: string; publish?: string } = {}
    if (created.external_id !== undefined) seen.create = created.external_id
    if (published.external_id !== undefined) seen.publish = published.external_id
    expect(seen).toEqual(expected)
  })

  it('rewrites what a check run in progress shows', async () => {
    const seen: [string, FetchInit][] = []
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async (url: string, init: FetchInit) => {
      seen.push([url, init])
      return respond(200, {})
    })
    await api?.update(7, { title: 'one of two', summary: 'table', text: '{}' })
    const [url, init] = seen[0] as [string, FetchInit]
    expect({ url, method: init.method, body: parse(init.body ?? '') }).toEqual({
      url: 'https://api.github.com/repos/o/r/check-runs/7',
      method: 'PATCH',
      body: { status: 'in_progress', output: { title: 'one of two', summary: 'table', text: '{}' } },
    })
  })

  it('completes a check run with its conclusion and output', async () => {
    const seen: [string, FetchInit][] = []
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', GITHUB_API_URL: 'https://api.example' },
      async (url: string, init: FetchInit) => {
        seen.push([url, init])
        return respond(200, {})
      }
    )
    await api?.complete(7, 'success', { title: 'done', summary: 'table' })
    const [url, init] = seen[0] as [string, FetchInit]
    expect({ url, method: init.method, body: parse(init.body ?? '') }).toEqual({
      url: 'https://api.example/repos/o/r/check-runs/7',
      method: 'PATCH',
      body: expect.objectContaining({ status: 'completed', conclusion: 'success', output: { title: 'done', summary: 'table' } }),
    })
  })

  it('publishes a check run already completed, in one request', async () => {
    const seen: [string, FetchInit][] = []
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async (url: string, init: FetchInit) => {
      seen.push([url, init])
      return respond(201, { id: 7 })
    })
    await api?.publish('pipeline plan', 'abc', 'success', { title: '2 chains, 5 tasks', summary: 'plan', text: '{}' })
    const [url, init] = seen[0] as [string, FetchInit]
    expect({ requests: seen.length, url, method: init.method, body: parse(init.body ?? '') }).toEqual({
      requests: 1,
      url: 'https://api.github.com/repos/o/r/check-runs',
      method: 'POST',
      body: expect.objectContaining({
        name: 'pipeline plan',
        head_sha: 'abc',
        status: 'completed',
        conclusion: 'success',
        output: { title: '2 chains, 5 tasks', summary: 'plan', text: '{}' },
      }),
    })
  })

  it('retries a publish that got no answer, then sends it', async () => {
    const waits: number[] = []
    let calls = 0
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async () => {
        calls += 1
        if (calls === 1) return respond(502, {})
        return respond(201, { id: 7 })
      },
      async (ms) => {
        waits.push(ms)
      }
    )
    await api?.publish('pipeline plan', 'abc', 'success', { title: 't', summary: 's' })
    expect({ calls, waits }).toEqual({ calls: 2, waits: [1000] })
  })

  it('fails on a refused request', async () => {
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => respond(403, {}))
    await expect(api?.create('lib-a (linux)', 'abc')).rejects.toThrow('POST https://api.github.com/repos/o/r/check-runs answered 403')
  })

  it('never retries a refusal', async () => {
    const waits: number[] = []
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async () => respond(422, {}),
      async (ms) => {
        waits.push(ms)
      }
    )
    const failure = await api?.update(7, { title: 't', summary: 's' }).then(
      () => null,
      (error: unknown) => error
    )
    expect({
      refusal: isForgeError(failure) && failure.kind === 'refused',
      status: isForgeError(failure) ? failure.detail : null,
      waits,
    }).toEqual({
      refusal: true,
      status: '422',
      waits: [],
    })
  })

  it('retries an update that got no answer, then sends it', async () => {
    const waits: number[] = []
    let calls = 0
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async () => {
        calls += 1
        if (calls === 1) throw new Error('fetch failed')
        return respond(200, {})
      },
      async (ms) => {
        waits.push(ms)
      }
    )
    await api?.update(7, { title: 't', summary: 's' })
    expect({ calls, waits }).toEqual({ calls: 2, waits: [1000] })
  })

  it('gives a completion up after the last server error, as no refusal', async () => {
    const waits: number[] = []
    let calls = 0
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async () => {
        calls += 1
        return respond(503, {})
      },
      async (ms) => {
        waits.push(ms)
      }
    )
    const failure = await api?.complete(7, 'success', { title: 't', summary: 's' }).then(
      () => null,
      (error: unknown) => error
    )
    expect({ calls, waits, kind: isForgeError(failure) ? failure.kind : null, message: (failure as Error).message }).toEqual({
      calls: CHECK_ATTEMPTS,
      waits: [1000, 2000],
      kind: 'unavailable',
      message: 'PATCH https://api.github.com/repos/o/r/check-runs/7 answered 503',
    })
  })

  it('sends a create once, whatever the answer', async () => {
    let calls = 0
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async () => {
        calls += 1
        throw new Error('fetch failed')
      },
      async () => undefined
    )
    const failure = await api?.create('lib-a (linux)', 'abc').then(
      () => null,
      (error: unknown) => error
    )
    expect({ message: (failure as Error).message, kind: isForgeError(failure) ? failure.kind : null, calls }).toEqual({
      message: 'fetch failed',
      kind: 'unavailable',
      calls: 1,
    })
  })

  it('waits a second before retrying by default', async () => {
    let calls = 0
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => {
      calls += 1
      return calls === 1 ? respond(502, {}) : respond(200, {})
    })
    const started = dateNow()
    await api?.update(7, { title: 't', summary: 's' })
    expect(dateNow() - started).toBeGreaterThanOrEqual(900)
  })

  it('answers the id of a check run created complete as its handle', async () => {
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => respond(201, { id: 8 }))
    expect(await api?.publish('pipeline plan', 'abc', 'success', { title: 't', summary: 's' })).toBe('8')
  })

  it.each([
    ['text that is not JSON', 'created'],
    ['an answer without an id', stringify({ name: 'x' })],
  ])('answers an empty handle for %s', async (_case, text) => {
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => ({
      ok: true,
      status: 201,
      text: async () => text,
    }))
    expect(await api?.create('lib-a (linux)', 'abc')).toBe('')
  })

  it('answers the handle it was given for a rewrite', async () => {
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async () => respond(200, {}))
    expect(await api?.update(7, { title: 't', summary: 's' })).toBe('7')
  })

  it('clips a summary longer than a check run holds', async () => {
    const bodies: { output: Output }[] = []
    const api = githubChecks({ GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, async (_url: string, init: FetchInit) => {
      bodies.push(parse(init.body ?? '') as { output: Output })
      return respond(200, {})
    })
    await api?.update(7, { title: 't', summary: 'x'.repeat(CHECK_TEXT_LIMIT + 1) })
    expect(bodies[0]?.output.summary.endsWith('… truncated; the pipeline-plan artifact holds the whole plan.')).toBe(true)
  })

  it('retries a request the host asks to send later, as no refusal', async () => {
    let calls = 0
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async () => {
        calls += 1
        return calls === 1 ? respond(429, {}) : respond(200, {})
      },
      async () => undefined
    )
    await api?.update(7, { title: 't', summary: 's' })
    expect(calls).toBe(2)
  })

  it('gives up a request that failed with something other than an error, as unavailable', async () => {
    const api = githubChecks(
      { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' },
      async () => Promise.reject('offline'),
      async () => undefined
    )
    const failure = await api?.create('lib-a (linux)', 'abc').then(
      () => null,
      (error: unknown) => error
    )
    expect({ kind: isForgeError(failure) ? failure.kind : null, message: (failure as Error).message }).toEqual({
      kind: 'unavailable',
      message: 'offline',
    })
  })
})

describe('externalIdOf', () => {
  it.each([
    [{ GITHUB_RUN_ID: '42', GITHUB_RUN_ATTEMPT: '3' }, '42/3'],
    [{ GITHUB_RUN_ID: '42' }, '42/1'],
    [{ GITHUB_RUN_ID: '' }, null],
    [{}, null],
  ])('names the run and attempt of %j as %s', (env, expected) => {
    expect(externalIdOf(env)).toBe(expected)
  })
})

describe('clip', () => {
  it('leaves short text alone', () => {
    expect(clip('short', 10)).toBe('short')
  })

  it('cuts long text to the limit and says so', () => {
    const cut = clip('x'.repeat(200), 100)
    expect({
      bytes: new TextEncoder().encode(cut).length,
      note: cut.endsWith('\n\n… truncated; the pipeline-plan artifact holds the whole plan.'),
    }).toEqual({
      bytes: 100,
      note: true,
    })
  })

  it('counts the limit in UTF-8 bytes and never splits a character', () => {
    const cut = clip('a → b\n'.repeat(50), 100)
    expect({ bytes: new TextEncoder().encode(cut).length <= 100, whole: !cut.includes('�'), clipped: cut.startsWith('a → b\n') }).toEqual({
      bytes: true,
      whole: true,
      clipped: true,
    })
  })
})
