import type { GitStandIn, MirrorBench, MirrorBenchSetup } from '../__test-utils__/mirrors'
import type { BufferedCall, GitResult } from '../git/run'
import type { MirrorSetting } from '../registry/documents'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { CREDENTIAL, CREDENTIAL_SECRET, MIRRORED_ID, mirrorBench } from '../__test-utils__/mirrors'
import { EMPTY_MIRROR_STATE, MOST_LISTED, MOST_MIRRORED, resetMirrorState } from './state'

const ONE = '1'.repeat(40)
const TWO = '2'.repeat(40)
const QUEUE = 'forge-mirror-push'

/** What a scripted Git answers one kind of call with. */
type Answer = (call: BufferedCall) => GitResult | Promise<GitResult>

/** The Git commands a run makes, each answered by a script or left to Git. */
type Script = Partial<Record<'for-each-ref' | 'ls-remote' | 'merge-base' | 'push', Answer>>

/**
 * Writes what a Git call resolved to.
 *
 * @param stdout - Its standard output.
 * @param code - Its exit code; 0 when omitted.
 * @param stderr - Its standard error; empty when omitted.
 * @returns The result.
 */
function said(stdout: string, code = 0, stderr = ''): GitResult {
  return { code, stdout: Buffer.from(stdout), truncated: false, stderr }
}

/**
 * Builds a stand-in for Git that answers the commands a script names and leaves the others to Git.
 *
 * @param script - The answers, by command.
 * @returns The stand-in.
 */
function scripted(script: Script): GitStandIn {
  return (call, real) => {
    const answer = script[call.args[2] as keyof Script]
    return answer === undefined ? real(call) : Promise.resolve(answer(call))
  }
}

/**
 * Lists branches, each named after its place.
 *
 * @param count - How many.
 * @param prefix - What every name begins with, after `refs/heads/`.
 * @returns The names, in order.
 */
function branches(count: number, prefix = 'b'): string[] {
  return Array.from({ length: count }, (_, index) => `refs/heads/${prefix}${`${index}`.padStart(5, '0')}`)
}

/**
 * Answers a push as a remote that takes every ref: one line per refspec, as `git push --porcelain` prints them.
 *
 * @param call - The push.
 * @param skip - A ref left out of the report, when given.
 * @returns What Git would resolve to.
 */
function taken(call: BufferedCall, skip?: string): GitResult {
  const lines = call.args.filter((argument) => /^[0-9a-f]{40}:refs\//.test(argument) && !argument.endsWith(`:${skip}`))
  return said(`To remote\n${lines.map((refspec) => `*\t${refspec}\t[new branch]`).join('\n')}\nDone\n`)
}

describe('a run of a push mirror that does not reach its remote', () => {
  const temp = useTempDir()

  /**
   * Builds a bench with a repository at `acme/widgets` and one job for it, and runs one turn.
   *
   * @param mirror - The repository's mirror.
   * @param over - What differs from the bench's own.
   * @param job - The job's payload beside the bench's own.
   * @returns The bench, its turn over.
   */
  const ran = async (
    mirror: MirrorSetting | null,
    over: Partial<MirrorBenchSetup> = {},
    job: Readonly<Record<string, string>> = {}
  ): Promise<MirrorBench> => {
    const bench = await mirrorBench({ root: temp.path, ...over })
    await bench.repository('widgets', mirror)
    await bench.registry.jobs.enqueue('mirror-push', { repository: MIRRORED_ID, path: 'acme/widgets', ...job })
    await bench.turn(bench.push)
    return bench
  }

  /**
   * Tells what a run left: its state, what it reported, whether its job is finished and how many Git calls it made.
   *
   * @param bench - A bench whose turn is over.
   * @returns What a spec compares.
   */
  const left = async (bench: MirrorBench): Promise<Record<string, unknown>> => ({
    state: await bench.stateOf(MIRRORED_ID),
    codes: bench.codes(),
    finished: bench.registry.jobs.counts()[QUEUE]?.finished,
    calls: bench.calls.length,
  })

  const push = (bench: MirrorBench): MirrorSetting => ({ direction: 'push', url: bench.url('widgets'), credential: null })
  const NOTHING = { state: null, codes: [], finished: 1, calls: 0 }

  it('makes no call while its queue holds no job', async () => {
    const bench = await mirrorBench({ root: temp.path })
    await bench.turn(bench.push)
    expect(bench.calls).toEqual([])
  })

  it('leaves its queue alone while the instance does not hold its lease', async () => {
    const bench = await mirrorBench({ root: temp.path })
    await bench.wake(await bench.repository('widgets', push(bench)))
    bench.state.held = false
    await bench.turn(bench.push)
    expect((await bench.stores.jobs.lease(QUEUE, { leaseMs: 1 })).map((job) => job.attempt)).toEqual([1])
  })

  it('finishes without effect the job of a repository that is gone', async () => {
    expect(await left(await ran(null, {}, { path: 'acme/gone' }))).toEqual(NOTHING)
  })

  it('finishes without effect the job of a repository whose path another now has', async () => {
    const bench = await ran(
      { direction: 'push', url: 'https://git.acme.example/widgets.git', credential: null },
      {},
      { repository: 'b'.repeat(32) }
    )
    expect(await left(bench)).toEqual(NOTHING)
  })

  it('finishes without effect the job of a repository that has no mirror any more', async () => {
    expect(await left(await ran(null))).toEqual(NOTHING)
  })

  it('finishes without effect the job of a repository whose mirror now pulls', async () => {
    expect(await left(await ran({ direction: 'pull', url: 'https://git.acme.example/widgets.git', credential: null }))).toEqual(NOTHING)
  })

  it('finishes without effect the job of a repository that is closing', async () => {
    const bench = await mirrorBench({ root: temp.path })
    await bench.wake(await bench.repository('widgets', push(bench)))
    bench.runtime.git.close(MIRRORED_ID)
    await bench.turn(bench.push)
    expect(await left(bench)).toEqual(NOTHING)
  })

  it('ends at once, without a call, for a URL the settings no longer allow', async () => {
    const bench = await ran({ direction: 'push', url: 'https://git.acme.example/widgets.git', credential: null })
    expect(await left(bench)).toEqual({
      state: { ...EMPTY_MIRROR_STATE, lastAttemptAt: bench.clock.now, lastError: 'url-not-allowed' },
      codes: ['mirror-push-failed'],
      finished: 1,
      calls: 0,
    })
  })

  it('ends at once, without a call, for a credential the environment no longer holds', async () => {
    const bench = await mirrorBench({ root: temp.path, held: { FORGE_CREDENTIAL_REMOTE: null } })
    await bench.wake(await bench.repository('widgets', { ...push(bench), credential: CREDENTIAL }))
    await bench.turn(bench.push)
    expect(await left(bench)).toEqual({
      state: { ...EMPTY_MIRROR_STATE, lastAttemptAt: bench.clock.now, lastError: 'credential-missing' },
      codes: ['mirror-push-failed'],
      finished: 1,
      calls: 0,
    })
  })
})

describe('a run of a push mirror over a scripted Git', () => {
  const temp = useTempDir()

  /**
   * Builds a bench whose Git follows a script, with a repository that pushes and one job for it, and runs one turn.
   *
   * @param script - The answers, by command.
   * @param signal - The signal of the turn, when a spec stops it.
   * @returns The bench, its turn over.
   */
  const ran = async (script: Script, signal?: AbortSignal): Promise<MirrorBench> => {
    const bench = await mirrorBench({ root: temp.path, git: scripted(script) })
    await bench.wake(await bench.repository('widgets', { direction: 'push', url: bench.url('widgets'), credential: null }))
    await bench.turn(bench.push, signal)
    return bench
  }

  /**
   * Tells how a run ended: what its state says failed, what it reported, and at which attempt its job is due again, if ever.
   *
   * @param bench - A bench whose turn is over.
   * @returns What a spec compares.
   */
  const ended = async (bench: MirrorBench): Promise<Record<string, unknown>> => {
    bench.clock.now += 86400000
    return {
      error: (await bench.stateOf(MIRRORED_ID))?.lastError,
      codes: bench.codes(),
      again: (await bench.stores.jobs.lease(QUEUE, { leaseMs: 1 })).map((job) => job.attempt),
    }
  }

  const lines = (refs: readonly string[], id: string, separator: string): string => refs.map((ref) => `${id}${separator}${ref}\n`).join('')
  const verbs = (bench: MirrorBench): (string | undefined)[] => bench.calls.map((call) => call.args[2])

  it('ends at once for more refs than a state keeps, before it asks the remote', async () => {
    const bench = await ran({ 'for-each-ref': () => said(lines(branches(MOST_MIRRORED + 1), ONE, ' ')) })
    expect({ ...(await ended(bench)), verbs: verbs(bench) }).toEqual({
      error: 'too-many-refs',
      codes: ['mirror-push-failed'],
      again: [],
      verbs: ['for-each-ref'],
    })
  })

  it('ends at once for refs whose names pass the bytes a state keeps, before it sends any', async () => {
    const long = branches(600).map((ref) => `${ref}${'x'.repeat(4000)}`)
    const bench = await ran({ 'for-each-ref': () => said(lines(long, ONE, ' ')), 'ls-remote': () => said('') })
    expect({ ...(await ended(bench)), verbs: verbs(bench) }).toEqual({
      error: 'too-many-refs',
      codes: ['mirror-push-failed'],
      again: [],
      verbs: ['for-each-ref', 'ls-remote'],
    })
  })

  it('ends at once for a reading of refs past the bound of its output', async () => {
    const bench = await ran({ 'for-each-ref': () => Promise.reject(new Error('git-output-too-large')) })
    expect(await ended(bench)).toEqual({ error: 'too-many-refs', codes: ['mirror-push-failed'], again: [] })
  })

  it("is tried again when Forge's own refs could not be read", async () => {
    const bench = await ran({ 'for-each-ref': () => said('', 128, 'fatal: not a git repository\n') })
    expect(await ended(bench)).toEqual({ error: 'exit 128: fatal: not a git repository', codes: ['mirror-push-failed'], again: [2] })
  })

  it('is tried again when the history of a ref could not be judged', async () => {
    const bench = await ran({
      'for-each-ref': () => said(lines(['refs/heads/main'], TWO, ' ')),
      'ls-remote': () => said(lines(['refs/heads/main'], ONE, '\t')),
      'merge-base': () => said('', 2, 'fatal: unreadable\n'),
    })
    expect(await ended(bench)).toEqual({ error: 'exit 2: fatal: unreadable', codes: ['mirror-push-failed'], again: [2] })
  })

  it('is tried again after a call that ran past its bound, recorded by its code', async () => {
    const bench = await ran({ 'ls-remote': () => Promise.reject(new Error('git-timed-out')) })
    expect(await ended(bench)).toEqual({ error: 'git-timed-out', codes: ['mirror-push-failed'], again: [2] })
  })

  it('records a failure of unknown content by a code of its own, never by its message', async () => {
    const bench = await ran({ 'ls-remote': () => Promise.reject(new Error(`no route with ${CREDENTIAL_SECRET}`)) })
    expect(await ended(bench)).toEqual({ error: 'mirror-failed', codes: ['mirror-push-failed'], again: [2] })
  })

  it('keeps what an earlier run mirrored when a later one fails', async () => {
    let failing = false
    const bench = await ran({
      'for-each-ref': () => said(lines(['refs/heads/main'], ONE, ' ')),
      'ls-remote': () => (failing ? said('', 128, 'fatal: unable to access\n') : said(lines(['refs/heads/main'], ONE, '\t'))),
    })
    failing = true
    await bench.registry.jobs.enqueue('mirror-push', { repository: MIRRORED_ID, path: 'acme/widgets' })
    await bench.turn(bench.push)
    expect(await bench.stateOf(MIRRORED_ID)).toEqual({
      ...EMPTY_MIRROR_STATE,
      lastMirrored: { 'refs/heads/main': ONE },
      lastAttemptAt: bench.clock.now,
      lastSuccessAt: bench.clock.now,
      lastError: 'exit 128: fatal: unable to access',
    })
  })

  it('sends its refs in pushes of a hundred, never atomic', async () => {
    const bench = await ran({
      'for-each-ref': () => said(lines(branches(250), ONE, ' ')),
      'ls-remote': () => said(''),
      push: (call) => taken(call),
    })
    const pushes = bench.calls.filter((call) => call.args[2] === 'push')
    expect({
      refs: pushes.map((call) => call.args.filter((argument) => argument.startsWith('--force-with-lease=')).length),
      atomic: pushes.some((call) => call.args.includes('--atomic')),
      mirrored: Object.keys((await bench.stateOf(MIRRORED_ID))?.lastMirrored ?? {}).length,
    }).toEqual({ refs: [100, 100, 50], atomic: false, mirrored: 250 })
  })

  it('counts the refs every push sent in its audit', async () => {
    const bench = await ran({
      'for-each-ref': () => said(lines(branches(250), ONE, ' ')),
      'ls-remote': () => said(''),
      push: (call) => taken(call),
    })
    expect(await bench.actions()).toEqual([['mirror.push', { updated: 250, diverged: 0, extra: 0 }]])
  })

  it('sends no further push after one that reported no ref at all', async () => {
    const bench = await ran({
      'for-each-ref': () => said(lines(branches(250), ONE, ' ')),
      'ls-remote': () => said(''),
      push: () => said('', 128, 'fatal: unable to access\n'),
    })
    expect({ pushes: verbs(bench).filter((verb) => verb === 'push').length, ...(await ended(bench)) }).toEqual({
      pushes: 1,
      error: 'exit 128: fatal: unable to access',
      codes: ['mirror-push-failed'],
      again: [2],
    })
  })

  it('fails for a ref a push did not report, and still sends the pushes after it', async () => {
    const bench = await ran({
      'for-each-ref': () => said(lines(branches(250), ONE, ' ')),
      'ls-remote': () => said(''),
      push: (call) => taken(call, 'refs/heads/b00007'),
    })
    const mirrored = (await bench.stateOf(MIRRORED_ID))?.lastMirrored ?? {}
    expect({
      pushes: verbs(bench).filter((verb) => verb === 'push').length,
      mirrored: Object.keys(mirrored).length,
      unreported: 'refs/heads/b00007' in mirrored,
      ...(await ended(bench)),
    }).toEqual({ pushes: 3, mirrored: 249, unreported: false, error: 'exit 0', codes: ['mirror-push-failed'], again: [2] })
  })

  it('lists the first thousand diverged refs by name and counts them all', async () => {
    const bench = await ran({
      'for-each-ref': () => said(lines(branches(MOST_LISTED + 500), TWO, ' ')),
      'ls-remote': () => said(lines(branches(MOST_LISTED + 500), ONE, '\t')),
      'merge-base': () => said('', 1),
    })
    const state = await bench.stateOf(MIRRORED_ID)
    expect({ listed: Object.keys(state?.diverged ?? {}), count: state?.divergedCount }).toEqual({
      listed: branches(MOST_LISTED),
      count: MOST_LISTED + 500,
    })
  })

  it('lists the first thousand extra refs by name and counts them all', async () => {
    const bench = await ran({ 'for-each-ref': () => said(''), 'ls-remote': () => said(lines(branches(MOST_LISTED + 200), ONE, '\t')) })
    const state = await bench.stateOf(MIRRORED_ID)
    expect({ listed: state?.extra, count: state?.extraCount }).toEqual({ listed: branches(MOST_LISTED), count: MOST_LISTED + 200 })
  })

  it('reports once a divergence of refs past those its state lists', async () => {
    const bench = await ran({
      'for-each-ref': () => said(lines(branches(MOST_LISTED + 500), TWO, ' ')),
      'ls-remote': () => said(lines(branches(MOST_LISTED + 500), ONE, '\t')),
      'merge-base': () => said('', 1),
    })
    expect(bench.codes()).toEqual(['mirror-diverged'])
  })
})

describe('a run of a push mirror that is interrupted', () => {
  const temp = useTempDir()

  /**
   * Builds a bench with a repository that pushes and one job for it.
   *
   * @param git - The stand-in for Git, given the bench once it exists.
   * @returns The bench.
   */
  const waiting = async (git: (bench: MirrorBench) => GitStandIn): Promise<MirrorBench> => {
    let standIn: GitStandIn = (call, real) => real(call)
    const bench = await mirrorBench({ root: temp.path, git: (call, real) => standIn(call, real) })
    standIn = git(bench)
    bench.remoteRepository('widgets')
    const record = await bench.repository('widgets', { direction: 'push', url: bench.url('widgets'), credential: null })
    bench.send(bench.directory(MIRRORED_ID), `${bench.commit('one')}:refs/heads/main`)
    await bench.wake(record)
    return bench
  }

  /**
   * Tells what a run left: its state, what it reported and audited, and whether its job is finished.
   *
   * @param bench - A bench whose turn is over.
   * @returns What a spec compares.
   */
  const left = async (bench: MirrorBench): Promise<Record<string, unknown>> => ({
    state: await bench.stateOf(MIRRORED_ID),
    codes: bench.codes(),
    actions: await bench.actions(),
    finished: bench.registry.jobs.counts()[QUEUE]?.finished,
  })

  it('finishes without a state when its next call meets a repository that is closing', async () => {
    const bench = await waiting((built) => async (call, real) => {
      const result = await real(call)
      if (call.args[2] === 'for-each-ref') built.runtime.git.close(MIRRORED_ID)
      return result
    })
    await bench.turn(bench.push)
    expect({ ...(await left(bench)), verbs: bench.calls.map((call) => call.args[2]) }).toEqual({
      state: null,
      codes: [],
      actions: [],
      finished: 1,
      verbs: ['for-each-ref', 'ls-remote'],
    })
  })

  it('finishes without a state when the repository began to close after its last call', async () => {
    const bench = await waiting((built) => async (call, real) => {
      const result = await real(call)
      if (call.args[2] === 'push') built.runtime.git.close(MIRRORED_ID)
      return result
    })
    await bench.turn(bench.push)
    expect(await left(bench)).toEqual({ state: null, codes: [], actions: [], finished: 1 })
  })

  it('drops what it learnt of a mirror an owner replaced meanwhile, and finishes', async () => {
    const bench = await waiting((built) => async (call, real) => {
      if (call.args[2] === 'ls-remote')
        await resetMirrorState({ runtime: built.runtime, collections: built.registry.collections }, MIRRORED_ID)
      return real(call)
    })
    await bench.turn(bench.push)
    expect(await left(bench)).toEqual({ state: EMPTY_MIRROR_STATE, codes: [], actions: [], finished: 1 })
  })

  it('leaves its job to its lease when its turn is told to stop during a call', async () => {
    const stopping = new AbortController()
    const bench = await waiting(() => (call, real) => {
      if (call.args[2] === 'ls-remote') stopping.abort()
      return real(call)
    })
    await bench.turn(bench.push, stopping.signal)
    expect(await left(bench)).toEqual({ state: null, codes: [], actions: [], finished: 0 })
  })

  it('leaves its job to its lease when its turn is told to stop while it waits for the background slot', async () => {
    const stopping = new AbortController()
    const bench = await waiting(() => (call, real) => real(call))
    await bench.runtime.pools.background.acquire(false, 0, stopping.signal)
    const turn = bench.turn(bench.push, stopping.signal)
    await bench.slotAsked(2)
    stopping.abort()
    await turn
    expect({ ...(await left(bench)), calls: bench.calls }).toEqual({ state: null, codes: [], actions: [], finished: 0, calls: [] })
  })

  it('gives the background slot back between its calls and after its last', async () => {
    const taken: number[] = []
    const bench = await waiting((built) => (call, real) => {
      taken.push(built.runtime.pools.background.inUse())
      return real(call)
    })
    await bench.turn(bench.push)
    expect([...taken, bench.runtime.pools.background.inUse()]).toEqual([1, 1, 1, 0])
  })
})
