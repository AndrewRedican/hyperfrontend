import type { MirrorBench, MirrorBenchSetup } from '../__test-utils__/mirrors'
import type { RepositoryRecord } from '../registry/documents'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { gitRemote } from '../__test-utils__/git-remote'
import { CREDENTIAL, CREDENTIAL_HEADER, CREDENTIAL_SECRET, MIRRORED_ID, mirrorBench } from '../__test-utils__/mirrors'
import { MIRROR_PULL_SCHEDULE } from './pull'
import { EMPTY_MIRROR_STATE, resetMirrorState } from './state'

const OTHER_ID = 'b'.repeat(32)
const THIRD_ID = 'c'.repeat(32)

/** A bench with one repository that pulls from a remote holding a branch and a tag. */
interface Pulling {
  /** The bench. */
  readonly bench: MirrorBench
  /** The directory of the remote's repository. */
  readonly source: string
  /** The commit the remote's branch and tag name. */
  readonly first: string
  /** The repository that pulls. */
  readonly record: RepositoryRecord
}

describe('the schedule of pull mirrors', () => {
  const temp = useTempDir()

  it('is named mirror-pull, as often as the environment says, its turns three background calls long at the default bound', async () => {
    const { pull } = await mirrorBench({ root: temp.path })
    expect({ name: pull.name, everyMs: pull.everyMs, maxTurnMs: pull.maxTurnMs }).toEqual({
      name: 'mirror-pull',
      everyMs: 60000,
      maxTurnMs: 1800000,
    })
  })

  it('gives its turns three times a longer bound of a background call', async () => {
    const { pull } = await mirrorBench({ root: temp.path, backgroundTimeoutMs: 1200000 })
    expect(pull.maxTurnMs).toBe(3600000)
  })

  it('never gives its turns less than fifteen minutes', async () => {
    const { pull } = await mirrorBench({ root: temp.path, backgroundTimeoutMs: 60000 })
    expect(pull.maxTurnMs).toBe(900000)
  })
})

describe('a pull mirror', () => {
  const temp = useTempDir()

  /**
   * Builds a bench whose remote holds `widgets` with a branch and a tag at one commit, and a repository that pulls from it.
   *
   * @param over - What differs from the bench's own.
   * @param credential - The credential the mirror names, or `null`.
   * @returns The bench, the remote's directory, the commit and the repository.
   */
  const pulling = async (over: Partial<MirrorBenchSetup> = {}, credential: string | null = null): Promise<Pulling> => {
    const bench = await mirrorBench({ root: temp.path, ...over })
    const source = bench.remoteRepository('widgets')
    const first = bench.commit('one')
    bench.send(source, `${first}:refs/heads/main`, `${first}:refs/tags/v1`)
    const record = await bench.repository('widgets', { direction: 'pull', url: bench.url('widgets'), credential })
    return { bench, source, first, record }
  }

  it('fetches the branches and the tags of its remote', async () => {
    const { bench, first } = await pulling()
    await bench.turn(bench.pull)
    expect(bench.refs(bench.directory(MIRRORED_ID))).toEqual({ 'refs/heads/main': first, 'refs/tags/v1': first })
  })

  it('follows a rewritten branch and a deleted tag, the remote being the truth', async () => {
    const { bench, source } = await pulling()
    await bench.turn(bench.pull)
    bench.client.local(['commit', '--quiet', '--amend', '-m', 'rewritten'], bench.work)
    const rewritten = bench.client.local(['rev-parse', 'HEAD'], bench.work).stdout.trim()
    bench.send(source, `${rewritten}:refs/heads/main`, ':refs/tags/v1')
    await bench.turn(bench.pull)
    expect(bench.refs(bench.directory(MIRRORED_ID))).toEqual({ 'refs/heads/main': rewritten })
  })

  it('takes in a file larger than the most a push to the repository may carry', async () => {
    const { bench, source, record } = await pulling()
    bench.client.commit(bench.work, { 'large.bin': Buffer.alloc(record.pushLimitBytes + 1, 0x61) }, 'large')
    const large = bench.client.local(['rev-parse', 'HEAD'], bench.work).stdout.trim()
    bench.send(source, `${large}:refs/heads/main`)
    await bench.turn(bench.pull)
    expect(bench.refs(bench.directory(MIRRORED_ID))['refs/heads/main']).toBe(large)
  })

  it('records the refs it fetched in the document a push records them in', async () => {
    const { bench, first } = await pulling()
    await bench.turn(bench.pull)
    expect((await bench.registry.collections.refs.get('forge', MIRRORED_ID))?.value.refs).toEqual({
      'refs/heads/main': first,
      'refs/tags/v1': first,
    })
  })

  it('audits what changed as a pull of the mirror', async () => {
    const { bench } = await pulling()
    await bench.turn(bench.pull)
    expect(await bench.actions()).toEqual([
      ['mirror.pull', { path: 'acme/widgets', created: 2, updated: 0, deleted: 0, refs: 'refs/heads/main,refs/tags/v1' }],
    ])
  })

  it('enqueues the events of a hook with the mirror as their pusher', async () => {
    const { bench } = await pulling()
    await bench.registry.collections.hooks.put(
      'forge',
      `${MIRRORED_ID}/${'d'.repeat(32)}`,
      { schema: 1, url: 'https://hooks.acme.example', events: ['push'], secret: 'ci', createdAt: 0 },
      null
    )
    await bench.turn(bench.pull)
    const [job] = await bench.stores.jobs.lease('forge-webhooks', { leaseMs: 60000 })
    expect(JSON.parse((job?.payload as { body: string }).body).pusher).toEqual({ kind: 'mirror', name: 'pull' })
  })

  it('writes when it ran and that it succeeded', async () => {
    const { bench } = await pulling()
    await bench.turn(bench.pull)
    expect(await bench.stateOf(MIRRORED_ID)).toEqual({
      ...EMPTY_MIRROR_STATE,
      lastAttemptAt: bench.clock.now,
      lastSuccessAt: bench.clock.now,
      lastError: null,
    })
  })

  it('sends its credential on every request as Basic, the user name of the settings before the secret', async () => {
    const { bench } = await pulling({ remote: { authorization: CREDENTIAL_HEADER } }, CREDENTIAL)
    await bench.turn(bench.pull)
    expect([
      (await bench.stateOf(MIRRORED_ID))?.lastError,
      ...new Set(bench.remote.requests.map((request) => request.authorization)),
    ]).toEqual([null, CREDENTIAL_HEADER])
  })

  it('sends no credential for a mirror that names none', async () => {
    const { bench } = await pulling()
    await bench.turn(bench.pull)
    expect([...new Set(bench.remote.requests.map((request) => request.authorization))]).toEqual([null])
  })

  it("hands Git its credential as configuration of the remote's origin, and never as an argument", async () => {
    const { bench } = await pulling({ remote: { authorization: CREDENTIAL_HEADER } }, CREDENTIAL)
    await bench.turn(bench.pull)
    const fetch = bench.calls.find((call) => call.args.includes('fetch'))
    expect({
      pair: fetch?.pairs?.[0],
      argued: fetch?.args.some((argument) => argument.includes(CREDENTIAL_SECRET) || argument.includes(CREDENTIAL_HEADER.slice(6))),
    }).toEqual({ pair: [`http.${bench.remote.origin}/.extraHeader`, `Authorization: ${CREDENTIAL_HEADER}`], argued: false })
  })

  it('gives the outbound route to its fetch and to no other call', async () => {
    const { bench } = await pulling()
    await bench.turn(bench.pull)
    expect(bench.calls.map((call) => [call.args[2], call.outbound === true, call.pairs !== undefined])).toEqual([
      ['fetch', true, true],
      ['for-each-ref', false, false],
    ])
  })

  it('reaches its remote through the proxy the instance states', async () => {
    const { bench } = await pulling({ route: (origin) => ({ proxy: origin, caFile: null }) })
    await bench.turn(bench.pull)
    expect([(await bench.stateOf(MIRRORED_ID))?.lastError, ...new Set(bench.remote.requests.map((request) => request.proxied))]).toEqual([
      null,
      true,
    ])
  })

  it('follows no redirect to another origin', async () => {
    const elsewhere = await gitRemote({ root: temp.resolve('elsewhere') })
    const { bench } = await pulling({
      remote: { answer: (request) => ({ status: 302, headers: { Location: `${elsewhere.origin}${request.path}` } }) },
    })
    await bench.turn(bench.pull)
    expect({ asked: bench.remote.requests.length > 0, followed: elsewhere.requests }).toEqual({ asked: true, followed: [] })
  })

  it("leaves Git's exit code and what it said in the state of a fetch that failed", async () => {
    const bench = await mirrorBench({ root: temp.path })
    await bench.repository('widgets', { direction: 'pull', url: bench.url('none'), credential: null })
    await bench.turn(bench.pull)
    expect((await bench.stateOf(MIRRORED_ID))?.lastError).toBe(`exit 128: fatal: repository '${bench.url('none')}/' not found`)
  })

  it('reports a fetch that failed by a code alone, under the name of its schedule', async () => {
    const bench = await mirrorBench({ root: temp.path })
    await bench.repository('widgets', { direction: 'pull', url: bench.url('none'), credential: null })
    await bench.turn(bench.pull)
    expect(bench.events).toEqual([
      { type: 'failure', code: 'mirror-pull-failed', name: 'Error', method: null, route: null, path: null, schedule: MIRROR_PULL_SCHEDULE },
    ])
  })

  it('keeps the time of its last success when a later fetch fails', async () => {
    let broken = false
    const { bench } = await pulling({ remote: { answer: () => (broken ? { status: 500 } : null) } })
    const succeeded = bench.clock.now
    await bench.turn(bench.pull)
    broken = true
    bench.clock.now += 60000
    await bench.turn(bench.pull)
    const state = await bench.stateOf(MIRRORED_ID)
    expect([state?.lastAttemptAt, state?.lastSuccessAt]).toEqual([succeeded + 60000, succeeded])
  })

  it('never records the credential a remote sent back in its refusal', async () => {
    const { bench } = await pulling(
      {
        remote: {
          answer: (request) => ({
            status: 403,
            headers: { 'Content-Type': 'text/plain' },
            body: `no access for ${request.authorization}\n`,
          }),
        },
      },
      CREDENTIAL
    )
    await bench.turn(bench.pull)
    const error = (await bench.stateOf(MIRRORED_ID))?.lastError as string
    expect({
      secret: error.includes(CREDENTIAL_SECRET),
      header: error.includes(CREDENTIAL_HEADER.slice(6)),
      replaced: error.includes('no access for Basic [credential]'),
    }).toEqual({ secret: false, header: false, replaced: true })
  })

  it('leaves a repository another holds to a later turn, as repository-busy, without a request or a report', async () => {
    const { bench } = await pulling()
    bench.registry.locks.tryAcquire(MIRRORED_ID)
    await bench.turn(bench.pull)
    expect({ error: (await bench.stateOf(MIRRORED_ID))?.lastError, requests: bench.remote.requests, codes: bench.codes() }).toEqual({
      error: 'repository-busy',
      requests: [],
      codes: [],
    })
  })

  it("gives the repository's lock back after a fetch", async () => {
    const { bench } = await pulling()
    await bench.turn(bench.pull)
    expect(typeof bench.registry.locks.tryAcquire(MIRRORED_ID)).toBe('function')
  })

  it('gives the background slot back after a fetch', async () => {
    const { bench } = await pulling()
    await bench.turn(bench.pull)
    expect(bench.runtime.pools.background.inUse()).toBe(0)
  })

  it('fetches nothing into a volume below its floor of free space, as volume-full, without a report', async () => {
    const { bench } = await pulling({ minFreeBytes: Number.MAX_SAFE_INTEGER })
    await bench.turn(bench.pull)
    expect({ error: (await bench.stateOf(MIRRORED_ID))?.lastError, requests: bench.remote.requests, codes: bench.codes() }).toEqual({
      error: 'volume-full',
      requests: [],
      codes: [],
    })
  })

  it('records and reports a URL the settings no longer allow, without a request', async () => {
    const { bench } = await pulling({ settings: () => ({ outbound: [] }) })
    await bench.turn(bench.pull)
    expect({ error: (await bench.stateOf(MIRRORED_ID))?.lastError, requests: bench.remote.requests, codes: bench.codes() }).toEqual({
      error: 'url-not-allowed',
      requests: [],
      codes: ['mirror-pull-failed'],
    })
  })

  it('records a credential the environment no longer holds, without a request', async () => {
    const { bench } = await pulling({ held: { FORGE_CREDENTIAL_REMOTE: null } }, CREDENTIAL)
    await bench.turn(bench.pull)
    expect({ error: (await bench.stateOf(MIRRORED_ID))?.lastError, requests: bench.remote.requests }).toEqual({
      error: 'credential-missing',
      requests: [],
    })
  })

  it('does nothing while the instance does not hold its lease', async () => {
    const { bench } = await pulling()
    bench.state.held = false
    await bench.turn(bench.pull)
    expect({ state: await bench.stateOf(MIRRORED_ID), calls: bench.calls }).toEqual({ state: null, calls: [] })
  })

  it('pulls only the repositories whose mirror pulls', async () => {
    const { bench } = await pulling()
    await bench.repository('gears', { direction: 'push', url: bench.url('gears'), credential: null }, OTHER_ID)
    await bench.repository('bolts', null, THIRD_ID)
    await bench.turn(bench.pull)
    expect([...new Set(bench.calls.map((call) => call.repository))]).toEqual([MIRRORED_ID])
  })

  it('writes no state for a repository that is closing', async () => {
    const { bench } = await pulling()
    bench.runtime.git.close(MIRRORED_ID)
    await bench.turn(bench.pull)
    expect({ state: await bench.stateOf(MIRRORED_ID), codes: bench.codes() }).toEqual({ state: null, codes: [] })
  })

  it('records a call that ran past its bound by its code', async () => {
    const { bench } = await pulling({ git: () => Promise.reject(new Error('git-timed-out')) })
    await bench.turn(bench.pull)
    expect((await bench.stateOf(MIRRORED_ID))?.lastError).toBe('git-timed-out')
  })

  it('records a failure of unknown content by a code of its own, never by its message', async () => {
    const { bench } = await pulling({ git: () => Promise.reject(new Error(`no route with ${CREDENTIAL_SECRET}`)) })
    await bench.turn(bench.pull)
    expect((await bench.stateOf(MIRRORED_ID))?.lastError).toBe('mirror-failed')
  })

  it('drops what a fetch learnt of a mirror an owner replaced meanwhile, and reports nothing', async () => {
    let replace = (): Promise<void> => Promise.resolve()
    const { bench } = await pulling({
      git: async () => {
        await replace()
        return { code: 1, stdout: Buffer.alloc(0), truncated: false, stderr: 'fatal: gone' }
      },
    })
    replace = () => resetMirrorState({ runtime: bench.runtime, collections: bench.registry.collections }, MIRRORED_ID)
    await bench.turn(bench.pull)
    expect({ state: await bench.stateOf(MIRRORED_ID), codes: bench.codes() }).toEqual({ state: EMPTY_MIRROR_STATE, codes: [] })
  })
})

describe('a turn of pull mirrors that is told to stop', () => {
  const temp = useTempDir()

  /**
   * Builds a bench with two repositories that pull, `gears` before `widgets` in the order of their paths, whose remote aborts a signal
   * as it takes its first request in.
   *
   * @param stopping - What the remote aborts.
   * @returns The bench.
   */
  const two = async (stopping: AbortController): Promise<MirrorBench> => {
    const bench = await mirrorBench({
      root: temp.path,
      remote: { before: (_request, index) => (index === 0 ? stopping.abort() : undefined) },
    })
    const first = bench.commit('one')
    for (const [name, id] of [
      ['gears', OTHER_ID],
      ['widgets', MIRRORED_ID],
    ] as const) {
      bench.send(bench.remoteRepository(name), `${first}:refs/heads/main`)
      await bench.repository(name, { direction: 'pull', url: bench.url(name), credential: null }, id)
    }
    return bench
  }

  it('records nothing of the fetch it cut, and pulls no repository after it', async () => {
    const stopping = new AbortController()
    const bench = await two(stopping)
    await bench.turn(bench.pull, stopping.signal)
    expect({ cut: await bench.stateOf(OTHER_ID), after: await bench.stateOf(MIRRORED_ID), codes: bench.codes() }).toEqual({
      cut: null,
      after: null,
      codes: [],
    })
  })

  it('is followed by a turn that starts after the repository it reached', async () => {
    const stopping = new AbortController()
    const bench = await two(stopping)
    await bench.turn(bench.pull, stopping.signal)
    await bench.turn(bench.pull)
    const order = bench.calls.filter((call) => call.args.includes('fetch')).map((call) => call.repository)
    expect(order).toEqual([OTHER_ID, MIRRORED_ID, OTHER_ID])
  })

  it('ends a fetch whose remote fell silent, and records nothing of it', async () => {
    const stopping = new AbortController()
    const bench = await mirrorBench({ root: temp.path, remote: { answer: () => 'never' } })
    await bench.repository('widgets', { direction: 'pull', url: bench.url('widgets'), credential: null })
    const turn = bench.turn(bench.pull, stopping.signal)
    await bench.remote.arrival(1)
    stopping.abort()
    await turn
    expect({ state: await bench.stateOf(MIRRORED_ID), codes: bench.codes() }).toEqual({ state: null, codes: [] })
  })

  it('stops waiting for the background slot, and makes no call', async () => {
    const stopping = new AbortController()
    const bench = await two(stopping)
    await bench.runtime.pools.background.acquire(false, 0, stopping.signal)
    const turn = bench.turn(bench.pull, stopping.signal)
    await bench.slotAsked(2)
    stopping.abort()
    await turn
    expect(bench.calls).toEqual([])
  })
})
