import type { MirrorBench, MirrorBenchSetup } from '../__test-utils__/mirrors'
import type { RepositoryRecord } from '../registry/documents'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { CREDENTIAL, CREDENTIAL_HEADER, CREDENTIAL_SECRET, MIRRORED_ID, mirrorBench } from '../__test-utils__/mirrors'
import { MIRROR_PUSH_EVERY_MS, MIRROR_PUSH_SCHEDULE, mirrorPushRetryPolicy } from './push'
import { EMPTY_MIRROR_STATE } from './state'

const MAIN = 'refs/heads/main'
const TAG = 'refs/tags/v1'
const QUEUE = 'forge-mirror-push'
const PENDING = `mirror-pending:${MIRRORED_ID}`

/** A bench with one repository that pushes to an empty repository of the remote. */
interface Pushing {
  /** The bench. */
  readonly bench: MirrorBench
  /** The directory of the remote's repository. */
  readonly target: string
  /** The directory of Forge's repository. */
  readonly local: string
  /** The repository that pushes. */
  readonly record: RepositoryRecord
  /** Asks for a run and runs one turn of the worker. */
  run(): Promise<void>
}

/**
 * Makes a commit beside the working tree's branch, which stays where it was: a commit that is no ancestor of what `main` gets next.
 *
 * @param bench - The bench whose working tree is written.
 * @param name - The branch and the message of the commit.
 * @returns The commit's object id.
 */
function aside(bench: MirrorBench, name: string): string {
  bench.client.local(['checkout', '--quiet', '-b', name], bench.work)
  const commit = bench.commit(name)
  bench.client.local(['checkout', '--quiet', 'main'], bench.work)
  return commit
}

describe('the policy of a mirror job', () => {
  it('is ten attempts, doubling from ten seconds to ten minutes, a fifth of each wait left to chance', () => {
    expect(mirrorPushRetryPolicy()).toEqual({ attempts: 10, baseMs: 10000, factor: 2, capMs: 600000, jitter: 0.2 })
  })

  it('is frozen', () => {
    expect(Object.isFrozen(mirrorPushRetryPolicy())).toBe(true)
  })
})

describe('the schedule of push mirrors', () => {
  const temp = useTempDir()

  /**
   * Leases a job in a turn that is cut at once, then tells whether the job is due again just before and at a time after.
   *
   * @param backgroundTimeoutMs - The bound of a background call.
   * @param afterMs - The time after the turn at which the lease is expected to end.
   * @returns How many jobs were due a millisecond before that time, and at it.
   */
  const dueAround = async (backgroundTimeoutMs: number, afterMs: number): Promise<number[]> => {
    const bench = await mirrorBench({ root: temp.path, backgroundTimeoutMs })
    await bench.wake(await bench.repository('widgets', { direction: 'push', url: bench.url('widgets'), credential: null }))
    await bench.turn(bench.push, AbortSignal.abort())
    bench.clock.now += afterMs - 1
    const before = await bench.stores.jobs.lease(QUEUE, { leaseMs: 1 })
    bench.clock.now += 1
    return [before.length, (await bench.stores.jobs.lease(QUEUE, { leaseMs: 1 })).length]
  }

  it('is named mirror-push, every second, its turns three background calls long at the default bound', async () => {
    const { push } = await mirrorBench({ root: temp.path })
    expect({ name: push.name, everyMs: push.everyMs, maxTurnMs: push.maxTurnMs }).toEqual({
      name: MIRROR_PUSH_SCHEDULE,
      everyMs: MIRROR_PUSH_EVERY_MS,
      maxTurnMs: 1800000,
    })
  })

  it('gives its turns three times a longer bound of a background call', async () => {
    const { push } = await mirrorBench({ root: temp.path, backgroundTimeoutMs: 1200000 })
    expect(push.maxTurnMs).toBe(3600000)
  })

  it('never gives its turns less than fifteen minutes', async () => {
    const { push } = await mirrorBench({ root: temp.path, backgroundTimeoutMs: 60000 })
    expect(push.maxTurnMs).toBe(900000)
  })

  it('leases a job for a minute longer than its turn at the default bound', async () => {
    expect(await dueAround(600000, 1860000)).toEqual([0, 1])
  })

  it('leases a job for a minute longer than its turn at a longer bound', async () => {
    expect(await dueAround(1200000, 3660000)).toEqual([0, 1])
  })
})

describe('a push mirror', () => {
  const temp = useTempDir()

  /**
   * Builds a bench with a repository that pushes to `widgets`, empty on the remote.
   *
   * @param over - What differs from the bench's own.
   * @param credential - The credential the mirror names, or `null`.
   * @returns The bench, both directories, the repository and a function that runs the mirror once.
   */
  const pushing = async (over: Partial<MirrorBenchSetup> = {}, credential: string | null = null): Promise<Pushing> => {
    const bench = await mirrorBench({ root: temp.path, ...over })
    const target = bench.remoteRepository('widgets')
    const record = await bench.repository('widgets', { direction: 'push', url: bench.url('widgets'), credential })
    const run = async (): Promise<void> => {
      await bench.wake(record)
      await bench.turn(bench.push)
    }
    return { bench, target, local: bench.directory(MIRRORED_ID), record, run }
  }

  /**
   * Builds that bench with a branch and a tag at one commit, mirrored once.
   *
   * @param over - What differs from the bench's own.
   * @returns The bench and the commit.
   */
  const mirrored = async (over: Partial<MirrorBenchSetup> = {}): Promise<Pushing & { readonly first: string }> => {
    const built = await pushing(over)
    const first = built.bench.commit('one')
    built.bench.send(built.local, `${first}:${MAIN}`, `${first}:${TAG}`)
    await built.run()
    return { ...built, first }
  }

  it('creates on its remote the branches and the tags Forge holds', async () => {
    const { bench, target, first } = await mirrored()
    expect(bench.refs(target)).toEqual({ [MAIN]: first, [TAG]: first })
  })

  it('records what the remote now holds of Forge, when it ran and that it succeeded', async () => {
    const { bench, first } = await mirrored()
    expect(await bench.stateOf(MIRRORED_ID)).toEqual({
      ...EMPTY_MIRROR_STATE,
      lastMirrored: { [MAIN]: first, [TAG]: first },
      lastAttemptAt: bench.clock.now,
      lastSuccessAt: bench.clock.now,
    })
  })

  it('audits a run by how many refs it sent, left diverged and found extra', async () => {
    const { bench } = await mirrored()
    expect(await bench.actions()).toEqual([['mirror.push', { updated: 2, diverged: 0, extra: 0 }]])
  })

  it('completes its job', async () => {
    const { bench } = await mirrored()
    bench.clock.now += 86400000
    expect({ due: await bench.stores.jobs.lease(QUEUE, { leaseMs: 1 }), counts: bench.registry.jobs.counts()[QUEUE] }).toEqual({
      due: [],
      counts: { enqueued: 1, finished: 1 },
    })
  })

  it('takes the mark of a waiting run away as it starts, so a push that lands meanwhile asks for another', async () => {
    const { bench } = await mirrored()
    expect(await bench.stores.keyValue.get('forge', PENDING)).toBe(null)
  })

  it('is asked for once by a burst of pushes', async () => {
    const { bench, record } = await pushing()
    for (let pushes = 0; pushes < 3; pushes++) await bench.wake(record)
    expect((await bench.stores.jobs.lease(QUEUE, { leaseMs: 1, limit: 10 })).length).toBe(1)
  })

  it('sends on a branch the remote still holds as last mirrored', async () => {
    const { bench, target, local, run, first } = await mirrored()
    const second = bench.commit('two')
    bench.send(local, `${second}:${MAIN}`)
    await run()
    expect(bench.refs(target)).toEqual({ [MAIN]: second, [TAG]: first })
  })

  it('sends a rewritten history over a branch the remote still holds as last mirrored', async () => {
    const { bench, target, local, run } = await mirrored()
    bench.client.local(['commit', '--quiet', '--amend', '-m', 'rewritten'], bench.work)
    const rewritten = bench.client.local(['rev-parse', 'HEAD'], bench.work).stdout.trim()
    bench.send(local, `${rewritten}:${MAIN}`)
    await run()
    expect(bench.refs(target)[MAIN]).toBe(rewritten)
  })

  it('deletes on its remote a tag Forge deleted, while the remote still holds what was mirrored', async () => {
    const { bench, target, local, run, first } = await mirrored()
    bench.send(local, `:${TAG}`)
    await run()
    expect({ remote: bench.refs(target), mirrored: (await bench.stateOf(MIRRORED_ID))?.lastMirrored }).toEqual({
      remote: { [MAIN]: first },
      mirrored: { [MAIN]: first },
    })
  })

  it('records a ref both sides already hold alike without sending it', async () => {
    const { bench, target, local, run } = await pushing()
    const first = bench.commit('one')
    bench.send(target, `${first}:${MAIN}`)
    bench.send(local, `${first}:${MAIN}`)
    await run()
    expect({
      mirrored: (await bench.stateOf(MIRRORED_ID))?.lastMirrored,
      pushed: bench.calls.some((call) => call.args.includes('push')),
    }).toEqual({
      mirrored: { [MAIN]: first },
      pushed: false,
    })
  })

  it('moves forward a branch the remote holds at an ancestor Forge never mirrored', async () => {
    const { bench, target, local, run } = await pushing()
    bench.send(target, `${bench.commit('one')}:${MAIN}`)
    const second = bench.commit('two')
    bench.send(local, `${second}:${MAIN}`)
    await run()
    expect(bench.refs(target)).toEqual({ [MAIN]: second })
  })

  it('leaves alone a branch the remote moved to a commit Forge does not hold, and lists it as diverged', async () => {
    const { bench, target, local, run } = await mirrored()
    const theirs = aside(bench, 'theirs')
    bench.send(target, `${theirs}:${MAIN}`)
    bench.send(local, `${bench.commit('two')}:${MAIN}`)
    await run()
    const state = await bench.stateOf(MIRRORED_ID)
    expect({ remote: bench.refs(target)[MAIN], diverged: state?.diverged, count: state?.divergedCount, error: state?.lastError }).toEqual({
      remote: theirs,
      diverged: { [MAIN]: theirs },
      count: 1,
      error: null,
    })
  })

  it('leaves alone a branch the remote moved to a commit Forge holds that is no ancestor', async () => {
    const { bench, target, local, run } = await mirrored()
    const theirs = aside(bench, 'theirs')
    bench.send(target, `${theirs}:${MAIN}`)
    bench.send(local, `${bench.commit('two')}:${MAIN}`, `${theirs}:refs/heads/theirs`)
    await run()
    expect({ remote: bench.refs(target)[MAIN], diverged: (await bench.stateOf(MIRRORED_ID))?.diverged }).toEqual({
      remote: theirs,
      diverged: { [MAIN]: theirs },
    })
  })

  it('keeps mirroring the other refs beside one that diverged', async () => {
    const { bench, target, local, run } = await mirrored()
    const theirs = aside(bench, 'theirs')
    bench.send(target, `${theirs}:${MAIN}`)
    const second = bench.commit('two')
    bench.send(local, `${second}:${MAIN}`, `${second}:refs/heads/next`)
    await run()
    expect(bench.refs(target)['refs/heads/next']).toBe(second)
  })

  it('leaves alone a tag someone deleted on the remote after it was mirrored, and lists it as diverged', async () => {
    const { bench, target, run, first } = await mirrored()
    bench.send(target, `:${TAG}`)
    await run()
    expect({ remote: bench.refs(target), diverged: (await bench.stateOf(MIRRORED_ID))?.diverged }).toEqual({
      remote: { [MAIN]: first },
      diverged: { [TAG]: null },
    })
  })

  it('leaves alone a branch of the remote that Forge never held, and lists it as extra', async () => {
    const { bench, target, run } = await mirrored()
    const theirs = aside(bench, 'theirs')
    bench.send(target, `${theirs}:refs/heads/theirs`)
    await run()
    const state = await bench.stateOf(MIRRORED_ID)
    expect({ remote: bench.refs(target)['refs/heads/theirs'], extra: state?.extra, count: state?.extraCount }).toEqual({
      remote: theirs,
      extra: ['refs/heads/theirs'],
      count: 1,
    })
  })

  it('forgets a tag neither side holds any more', async () => {
    const { bench, target, local, run, first } = await mirrored()
    bench.send(target, `:${TAG}`)
    bench.send(local, `:${TAG}`)
    await run()
    const state = await bench.stateOf(MIRRORED_ID)
    expect({ mirrored: state?.lastMirrored, diverged: state?.diverged }).toEqual({ mirrored: { [MAIN]: first }, diverged: {} })
  })

  it('never overwrites a branch the remote moved between the reading of its refs and the push', async () => {
    let move = (): void => undefined
    const { bench, target, local, run } = await mirrored({
      remote: { before: (request) => (request.path.endsWith('/info/refs?service=git-receive-pack') ? move() : undefined) },
    })
    const theirs = aside(bench, 'theirs')
    bench.send(target, `${theirs}:refs/kept/theirs`)
    bench.send(local, `${bench.commit('two')}:${MAIN}`)
    move = () => void bench.client.local(['--git-dir', target, 'update-ref', MAIN, theirs], temp.path)
    await run()
    expect({ remote: bench.refs(target)[MAIN], diverged: (await bench.stateOf(MIRRORED_ID))?.diverged }).toEqual({
      remote: theirs,
      diverged: { [MAIN]: null },
    })
  })

  it('reports a diverged ref once, however often it runs while the remote holds the same', async () => {
    const { bench, target, local, run } = await mirrored()
    bench.send(target, `${aside(bench, 'theirs')}:${MAIN}`)
    bench.send(local, `${bench.commit('two')}:${MAIN}`)
    await run()
    await run()
    expect(bench.events).toEqual([
      { type: 'failure', code: 'mirror-diverged', name: 'Error', method: null, route: null, path: null, schedule: MIRROR_PUSH_SCHEDULE },
    ])
  })

  it('reports a diverged ref again once the remote holds another value', async () => {
    const { bench, target, local, run } = await mirrored()
    bench.send(target, `${aside(bench, 'theirs')}:${MAIN}`)
    bench.send(local, `${bench.commit('two')}:${MAIN}`)
    await run()
    bench.send(target, `${aside(bench, 'again')}:${MAIN}`)
    await run()
    expect(bench.codes()).toEqual(['mirror-diverged', 'mirror-diverged'])
  })

  it('sends its credential on every request as Basic, the user name of the settings before the secret', async () => {
    const { bench, target, local, run } = await pushing({ remote: { authorization: CREDENTIAL_HEADER } }, CREDENTIAL)
    const first = bench.commit('one')
    bench.send(local, `${first}:${MAIN}`)
    await run()
    expect([bench.refs(target)[MAIN], ...new Set(bench.remote.requests.map((request) => request.authorization))]).toEqual([
      first,
      CREDENTIAL_HEADER,
    ])
  })

  it('names its credential in no argument of any call', async () => {
    const { bench, local, run } = await pushing({ remote: { authorization: CREDENTIAL_HEADER } }, CREDENTIAL)
    bench.send(local, `${bench.commit('one')}:${MAIN}`)
    await run()
    const said = bench.calls.flatMap((call) => call.args).join(' ')
    expect([said.includes(CREDENTIAL_SECRET), said.includes(CREDENTIAL_HEADER.slice(6))]).toEqual([false, false])
  })

  it('gives the outbound route and its credential to the calls that reach the remote, and to no other', async () => {
    const { bench, target, local, run } = await pushing({ remote: { authorization: CREDENTIAL_HEADER } }, CREDENTIAL)
    bench.send(target, `${bench.commit('one')}:${MAIN}`)
    bench.send(local, `${bench.commit('two')}:${MAIN}`)
    await run()
    expect(bench.calls.map((call) => [call.args[2], call.outbound === true, call.pairs?.length])).toEqual([
      ['for-each-ref', false, 0],
      ['ls-remote', true, 4],
      ['merge-base', false, 0],
      ['push', true, 4],
    ])
  })

  it('reaches its remote through the proxy the instance states', async () => {
    const { bench, local, run } = await pushing({ route: (origin) => ({ proxy: origin, caFile: null }) })
    bench.send(local, `${bench.commit('one')}:${MAIN}`)
    await run()
    expect([(await bench.stateOf(MIRRORED_ID))?.lastError, ...new Set(bench.remote.requests.map((request) => request.proxied))]).toEqual([
      null,
      true,
    ])
  })
})

describe('a push mirror whose remote refuses', () => {
  const temp = useTempDir()

  /**
   * Builds a bench whose remote takes no deletion of a branch, with two branches mirrored, one of which Forge then deletes while it
   * gains a third, and runs the mirror again.
   *
   * @returns The bench, the remote's directory and the commit of every branch.
   */
  const refused = async (): Promise<{ readonly bench: MirrorBench; readonly target: string; readonly first: string }> => {
    const bench = await mirrorBench({ root: temp.path })
    const target = bench.remoteRepository('widgets')
    bench.client.local(['--git-dir', target, 'config', 'receive.denyDeletes', 'true'], temp.path)
    const record = await bench.repository('widgets', { direction: 'push', url: bench.url('widgets'), credential: null })
    const first = bench.commit('one')
    bench.send(bench.directory(MIRRORED_ID), `${first}:${MAIN}`, `${first}:refs/heads/old`)
    await bench.wake(record)
    await bench.turn(bench.push)
    bench.clock.now += 1000
    bench.send(bench.directory(MIRRORED_ID), ':refs/heads/old', `${first}:refs/heads/new`)
    await bench.wake(record)
    await bench.turn(bench.push)
    return { bench, target, first }
  }

  it('fails its run for a ref the remote would not take, which is no divergence', async () => {
    const { bench } = await refused()
    const state = await bench.stateOf(MIRRORED_ID)
    expect({ failed: state?.lastError?.startsWith('exit 1: '), diverged: state?.diverged, count: state?.divergedCount }).toEqual({
      failed: true,
      diverged: {},
      count: 0,
    })
  })

  it('still sends the refs the remote takes beside the one it refuses', async () => {
    const { bench, target, first } = await refused()
    expect(bench.refs(target)).toEqual({ [MAIN]: first, 'refs/heads/new': first, 'refs/heads/old': first })
  })

  it('keeps as mirrored the value the remote still holds of the ref it refused', async () => {
    const { bench, first } = await refused()
    expect((await bench.stateOf(MIRRORED_ID))?.lastMirrored).toEqual({ [MAIN]: first, 'refs/heads/new': first, 'refs/heads/old': first })
  })

  it('keeps the time of its last success', async () => {
    const { bench } = await refused()
    const state = await bench.stateOf(MIRRORED_ID)
    expect([state?.lastAttemptAt, state?.lastSuccessAt]).toEqual([bench.clock.now, bench.clock.now - 1000])
  })

  it('reports the run as failed, by a code alone', async () => {
    const { bench } = await refused()
    expect(bench.events).toEqual([
      { type: 'failure', code: 'mirror-push-failed', name: 'Error', method: null, route: null, path: null, schedule: MIRROR_PUSH_SCHEDULE },
    ])
  })

  it("is tried again by its job's policy", async () => {
    const { bench } = await refused()
    bench.clock.now += mirrorPushRetryPolicy().capMs as number
    expect((await bench.stores.jobs.lease(QUEUE, { leaseMs: 1 })).map((job) => job.attempt)).toEqual([2])
  })

  it("leaves Git's exit code and what it said in the state of a remote it could not read", async () => {
    const bench = await mirrorBench({ root: temp.path })
    await bench.wake(await bench.repository('widgets', { direction: 'push', url: bench.url('none'), credential: null }))
    await bench.turn(bench.push)
    expect((await bench.stateOf(MIRRORED_ID))?.lastError).toBe(`exit 128: fatal: repository '${bench.url('none')}/' not found`)
  })

  it('ends its job dead after the last attempt of its policy, and reports that', async () => {
    const bench = await mirrorBench({ root: temp.path })
    await bench.repository('widgets', { direction: 'push', url: bench.url('none'), credential: null })
    await bench.registry.jobs.enqueue('mirror-push', { repository: MIRRORED_ID, path: 'acme/widgets' }, { retry: { attempts: 1 } })
    await bench.turn(bench.push)
    expect({ codes: bench.codes(), counts: bench.registry.jobs.counts()[QUEUE] }).toEqual({
      codes: ['mirror-push-dead'],
      counts: { enqueued: 1, finished: 1 },
    })
  })
})
