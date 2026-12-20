import type { RunStateStandIn } from './__test-utils__/run-state'
import { createDeferred, describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { startForgejo } from './__test-utils__/forgejo'
import { useRepository } from './__test-utils__/repository'
import { startRunState } from './__test-utils__/run-state'
import { attemptOf, headerOf, summaryOf } from './__test-utils__/runs'
import { runWatchCommand, watchWith } from './watch'

/** What a watch answered and wrote. */
interface Watched {
  /** The exit code. */
  readonly code: number
  /** The lines of the run. */
  readonly said: string[]
  /** The lines of the command. */
  readonly noted: string[]
}

/** The attempt of a run that succeeded. */
const SUCCEEDED = attemptOf({ status: 'ended', outcome: 'success' })

describe('hf watch', () => {
  const repository = useRepository()

  /**
   * Starts a run-state stand-in that holds one main run, and names it in the settings.
   *
   * @param hosts - The hosts the settings declare
   * @returns The stand-in
   */
  async function runStateWith(hosts?: Record<string, unknown>): Promise<RunStateStandIn> {
    const runState = await startRunState({ runs: [summaryOf()], attempts: { '7/1': SUCCEEDED } })
    repository().configure({
      changeRequests: { runState: { origin: runState.origin, tenant: 'acme', host: 'github' }, ...(hosts === undefined ? {} : { hosts }) },
    })
    return runState
  }

  /**
   * Runs `hf watch` in the repository, with a clock that stands still and waits that end at once.
   *
   * @param argv - The arguments after `watch`
   * @returns What it answered and wrote
   */
  async function watched(argv: readonly string[]): Promise<Watched> {
    const said: string[] = []
    const noted: string[] = []
    const session = { root: repository().root, say: (line: string) => void said.push(line), note: (line: string) => void noted.push(line) }
    const code = await watchWith(argv, session, { now: () => 0, pause: async () => true, signal: new AbortController().signal })
    return { code, said, noted }
  }

  it('says where to name the run-state service, and exits 2, without a configuration', async () => {
    expect(await watched(['--once'])).toEqual({
      code: 2,
      said: [],
      noted: ['hf watch: no run-state service: set changeRequests.runState in hooks.config.ts'],
    })
  })

  it('says where to name the run-state service, and exits 2, without its settings', async () => {
    repository().configure({ changeRequests: { open: false } })
    expect((await watched([])).code).toBe(2)
  })

  it.each([['--follow'], ['--branch'], ['--commit='], ['feature']])('refuses %s', async (arg) => {
    await expect(watched([arg])).rejects.toThrow('watch takes --branch=<branch>, --commit=<sha> and --once')
  })

  it('follows the run of the commit named, printing its lines', async () => {
    await runStateWith()
    expect(await watched(['--once', `--commit=${repository().git(['rev-parse', 'HEAD'])}`])).toEqual({
      code: 0,
      said: [
        'run https://ci.example.com/runs/7 (main, attempt 1)',
        'planning',
        'success: 0 succeeded, 0 failed, 0 skipped, 0 cancelled',
        'https://ci.example.com/runs/7',
      ],
      noted: [],
    })
  })

  it('asks the service for the runs of the commit named', async () => {
    const runState = await runStateWith()
    const commit = repository().git(['rev-parse', 'HEAD'])
    await watched(['--once', `--commit=${commit}`])
    expect(runState.received[0]).toBe(`/v1/acme/runs?commit=${commit}`)
  })

  it.each([
    ['by its short id', (commit: string) => commit.slice(0, 7)],
    ['in capitals', (commit: string) => commit.toUpperCase()],
    ['by a short id in capitals', (commit: string) => commit.slice(0, 9).toUpperCase()],
  ])('asks the service for the whole id in lower case of a commit named %s', async (_title, named) => {
    const runState = await runStateWith()
    const commit = repository().git(['rev-parse', 'HEAD'])
    await watched(['--once', `--commit=${named(commit)}`])
    expect(runState.received[0]).toBe(`/v1/acme/runs?commit=${commit}`)
  })

  it.each([['a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'], ['--all'], ['feature..main']])(
    'refuses %s, a commit the repository does not hold, asks nothing and exits 2',
    async (named) => {
      const runState = await runStateWith()
      const outcome = await watched(['--once', `--commit=${named}`])
      expect({ ...outcome, asked: runState.received }).toEqual({
        code: 2,
        said: [],
        noted: [`hf watch: no commit ${named} in this repository`],
        asked: [],
      })
    }
  )

  it('follows the current branch at the commit last pushed, saying how many local commits are not pushed', async () => {
    const runState = await runStateWith()
    repository().git(['push', '-q', '-u', 'origin', 'feature'])
    const pushed = repository().git(['rev-parse', 'HEAD'])
    repository().commit('fix: not pushed yet')
    const { said } = await watched(['--once'])
    expect({ first: said[0], asked: runState.received[0] }).toEqual({
      first: `watching ${pushed.slice(0, 7)}, the last pushed; 1 local commits are not pushed`,
      asked: `/v1/acme/runs?commit=${pushed}`,
    })
  })

  it('follows a branch never pushed at its own commit', async () => {
    const runState = await runStateWith()
    await watched(['--once', '--branch=feature'])
    expect(runState.received[0]).toBe(`/v1/acme/runs?commit=${repository().git(['rev-parse', 'feature'])}`)
  })

  it('says there is no branch to watch on a detached head, and exits 2', async () => {
    await runStateWith()
    repository().git(['checkout', '-q', '--detach'])
    expect(await watched(['--once'])).toEqual({
      code: 2,
      said: [],
      noted: ['hf watch: no branch to watch: name one with --branch=<branch>, or a commit with --commit=<sha>'],
    })
  })

  it('says a branch that does not exist has no commit to watch, and exits 2', async () => {
    await runStateWith()
    expect(await watched(['--once', '--branch=missing'])).toEqual({ code: 2, said: [], noted: ['hf watch: no commit of missing to watch'] })
  })

  it("follows the branch's change request's own run over a newer main run", async () => {
    const host = await startForgejo([{ head: 'feature', base: 'main', title: 'feat: add a page' }])
    const runState = await runStateWith({ 'code.test': { kind: 'forgejo', origin: host.origin } })
    runState.held.runs = [summaryOf({ run: '8', startedAt: 9_000 }), summaryOf({ kind: 'change', change: '1' })]
    repository().git(['push', '-q', '-u', 'origin', 'feature'])
    expect((await watched(['--once'])).said[0]).toBe('run https://ci.example.com/runs/7 (change, attempt 1)')
  })

  it('follows the main run where the change request cannot be found', async () => {
    const host = await startForgejo([], () => ({ status: 500, body: { message: 'down' } }))
    const runState = await runStateWith({ 'code.test': { kind: 'forgejo', origin: host.origin } })
    runState.held.runs = [summaryOf({ run: '8', startedAt: 9_000, url: null }), summaryOf({ kind: 'change', change: '1' })]
    repository().git(['push', '-q', '-u', 'origin', 'feature'])
    expect((await watched(['--once'])).said[0]).toBe('run 8 (main, attempt 1)')
  })

  it('follows the main run where the host has no adapter for change requests', async () => {
    const runState = await runStateWith({ 'code.test': { kind: 'forge' } })
    runState.held.runs = [summaryOf({ run: '8', startedAt: 9_000, url: null }), summaryOf({ kind: 'change', change: '1' })]
    repository().git(['push', '-q', '-u', 'origin', 'feature'])
    expect((await watched(['--once'])).said[0]).toBe('run 8 (main, attempt 1)')
  })
})

describe('runWatchCommand', () => {
  const repository = useRepository()

  /**
   * Starts `hf watch` as the command line does, keeping what it wrote.
   *
   * @param argv - The arguments after `watch`
   * @returns What it will answer, and the lines so far
   */
  function started(argv: readonly string[]): { readonly code: Promise<number>; readonly said: string[] } {
    const said: string[] = []
    const session = { root: repository().root, say: (line: string) => void said.push(line), note: (line: string) => void said.push(line) }
    return { code: runWatchCommand(argv, session), said }
  }

  /** Does what Ctrl-C does to the command: calls the listener it added last. */
  function interrupt(): void {
    ;(process.listeners('SIGINT').at(-1) as () => void)()
  }

  /**
   * Names a run-state stand-in in the settings.
   *
   * @param runState - The stand-in
   */
  function configured(runState: RunStateStandIn): void {
    repository().configure({ changeRequests: { runState: { origin: runState.origin, tenant: 'acme', host: 'github' } } })
  }

  /**
   * Names the repository's commit by its short id.
   *
   * @returns The short id
   */
  function short(): string {
    return repository().git(['rev-parse', '--short=7', 'HEAD'])
  }

  it('prints the state of a run once', async () => {
    configured(await startRunState({ runs: [summaryOf()], attempts: { '7/1': attemptOf() } }))
    expect(await started(['--once', `--commit=${short()}`]).code).toBe(3)
  })

  it('ends with 130 on Ctrl-C while it waits, and prints nothing more', async () => {
    configured(await startRunState())
    const watch = started([`--commit=${short()}`])
    await waitUntil(() => watch.said.length === 1)
    interrupt()
    expect({ code: await watch.code, said: watch.said }).toEqual({ code: 130, said: [`waiting: no run of ${short()} yet`] })
  })

  it('prints nothing after Ctrl-C that came while a read was answered', async () => {
    const answered = createDeferred<void>()
    const runState = await startRunState({ hold: answered.promise })
    configured(runState)
    const watch = started([`--commit=${short()}`])
    await waitUntil(() => runState.received.length === 1)
    interrupt()
    answered.resolve()
    expect({ code: await watch.code, said: watch.said }).toEqual({ code: 130, said: [] })
  })

  it('ends with 130 on Ctrl-C without waiting for the answer of a read in flight', async () => {
    const runState = await startRunState({ hold: createDeferred<void>().promise })
    configured(runState)
    const watch = started([`--commit=${short()}`])
    await waitUntil(() => runState.received.length === 1)
    interrupt()
    expect(await watch.code).toBe(130)
  })

  it('ends with 130 on Ctrl-C while the credential helper is asked, and ends the helper', async () => {
    const host = await startForgejo([{ head: 'feature', base: 'main', title: 'feat: add a page' }])
    const runState = await startRunState()
    repository().configure({
      changeRequests: {
        runState: { origin: runState.origin, tenant: 'acme', host: 'github' },
        hosts: { 'code.test': { kind: 'forgejo', origin: host.origin } },
      },
    })
    repository().git(['push', '-q', '-u', 'origin', 'feature'])
    const hung = await repository().hang()
    const watch = started(['--once'])
    await hung.started
    interrupt()
    expect({ code: await watch.code, helper: await hung.ended.then(() => 'ended') }).toEqual({ code: 130, helper: 'ended' })
  })

  it('stops listening for Ctrl-C once it ends', async () => {
    configured(
      await startRunState({
        runs: [summaryOf()],
        attempts: { '7/1': attemptOf({ header: headerOf(), status: 'ended', outcome: 'success' }) },
      })
    )
    const before = process.listenerCount('SIGINT')
    await started(['--once', `--commit=${short()}`]).code
    expect(process.listenerCount('SIGINT')).toBe(before)
  })
})
