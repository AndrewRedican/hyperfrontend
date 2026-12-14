import type { ChildProcess } from 'node:child_process'
import type { ServiceEvent } from '@hyperfrontend/server'
import type { GitRunnerDeps } from './run'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, jest, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { WAIT_MS } from '../__test-utils__/wait'
import { SYSTEM_CLOCK } from '../clock'
import { prepareDataDirectory } from '../data-dir'
import { defaultKillTree } from './end'
import { createGitRunner, isRepositoryClosing } from './run'

const STAND_IN = fileURLToPath(new URL('../__test-utils__/stand-in-git.ts', import.meta.url))
// why: the limit only ends a call that hangs, so no case here is about it; a spawn on a Windows runner takes several times what it does on an idle Linux machine
const CALL_LIMIT_MS = 60000

/**
 * Waits for a child to close.
 *
 * @param child - A child of the runner.
 * @returns A promise that settles with its exit code when it closes.
 */
function closed(child: ChildProcess): Promise<number | null> {
  return new Promise((resolve) => child.once('close', (code: number | null) => resolve(code)))
}

/**
 * Tells whether a process has ended, by a signal that is delivered to none.
 *
 * @param pid - The process id.
 * @returns `true` once no such process runs.
 */
function hasEnded(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return false
  } catch {
    return true
  }
}

describe('createGitRunner', () => {
  const temp = useTempDir()

  /**
   * Builds a runner over the spec's data directory.
   *
   * @param over - Members laid over the defaults: the real Git, this platform, the system's clock.
   * @returns A runner over the spec's own data directory.
   */
  const runner = (over: Partial<GitRunnerDeps> = {}): ReturnType<typeof createGitRunner> =>
    createGitRunner({
      command: ['git'],
      layout: prepareDataDirectory(temp.path),
      inherited: process.env,
      outbound: { proxy: 'http://proxy.internal:3128', caFile: null },
      platform: process.platform,
      killTree: defaultKillTree(process.env['SystemRoot']),
      clock: SYSTEM_CLOCK,
      report: jest.fn(),
      ...over,
    })

  /**
   * Builds a runner of the stand-in Git in a mode.
   *
   * @param mode - What the stand-in does: `version:<text>`, `silent`, `exit:<code>`, `flood:<bytes>` or `stdin`.
   * @returns A runner whose every call starts the stand-in in that mode.
   */
  const standIn = (mode: string): ReturnType<typeof createGitRunner> => runner({ command: [process.execPath, STAND_IN, mode] })

  /**
   * Waits until every child of the calls naming a repository has closed. A call settles as its child is told to end, and on Windows a
   * directory a running child works in cannot be removed.
   *
   * @param git - The runner the calls went through.
   * @param repository - The id the calls named.
   * @returns A promise that settles once no child of those calls is open.
   */
  const allClosed = (git: ReturnType<typeof createGitRunner>, repository: string): Promise<boolean> =>
    waitUntil(() => git.inFlight(repository) === 0, { timeout: WAIT_MS })

  it("answers Git's output and exit code", async () => {
    const result = await runner().run({ args: ['--version'], repository: null, timeoutMs: CALL_LIMIT_MS, capBytes: 4096 })
    expect({ code: result.code, version: result.stdout.toString().startsWith('git version '), truncated: result.truncated }).toEqual({
      code: 0,
      version: true,
      truncated: false,
    })
  })

  it('answers a non-zero exit and keeps the end of standard error when asked', async () => {
    const result = await standIn('exit:3').run({
      args: ['a', 'b'],
      repository: null,
      timeoutMs: CALL_LIMIT_MS,
      capBytes: 4096,
      keepStderr: true,
    })
    expect({ code: result.code, stdout: result.stdout.toString(), stderr: result.stderr }).toEqual({
      code: 3,
      stdout: 'out a b\n',
      stderr: 'stand-in error\n',
    })
  })

  it('keeps no standard error unless asked', async () => {
    expect((await standIn('exit:1').run({ args: [], repository: null, timeoutMs: CALL_LIMIT_MS, capBytes: 4096 })).stderr).toBe('')
  })

  it('ends a child past its time limit and rejects', async () => {
    const git = standIn('silent')
    const refusal = await git.run({ args: [], repository: 'late', timeoutMs: 300, capBytes: 4096 }).catch((error: Error) => error.message)
    await allClosed(git, 'late')
    expect(refusal).toBe('git-timed-out')
  })

  it('ends a child and rejects once the signal of its call aborts', async () => {
    const git = standIn('silent')
    const stop = new AbortController()
    const call = git.run({ args: [], repository: 'stopped', timeoutMs: CALL_LIMIT_MS, capBytes: 4096, signal: stop.signal })
    stop.abort()
    const refusal = await call.catch((error: Error) => error.message)
    await allClosed(git, 'stopped')
    expect(refusal).toBe('git-aborted')
  })

  it('spawns nothing for a call whose signal has already aborted', async () => {
    const git = standIn('silent')
    const refusal = await git
      .run({ args: [], repository: 'never', timeoutMs: CALL_LIMIT_MS, capBytes: 4096, signal: AbortSignal.abort() })
      .catch((error: Error) => error.message)
    expect({ refusal, inFlight: git.inFlight('never') }).toEqual({ refusal: 'git-aborted', inFlight: 0 })
  })

  it('answers a call whose signal aborts only after its child has closed', async () => {
    const stop = new AbortController()
    const result = await runner().run({
      args: ['--version'],
      repository: null,
      timeoutMs: CALL_LIMIT_MS,
      capBytes: 4096,
      signal: stop.signal,
    })
    stop.abort()
    expect(result.code).toBe(0)
  })

  it('ends a child past its cap and rejects by default', async () => {
    const git = standIn('flood:100000')
    const refusal = await git
      .run({ args: [], repository: 'flood', timeoutMs: CALL_LIMIT_MS, capBytes: 100 })
      .catch((error: Error) => error.message)
    await allClosed(git, 'flood')
    expect(refusal).toBe('git-output-too-large')
  })

  it('ends a child past its cap and resolves with the output cut when asked to', async () => {
    const git = standIn('flood:100000')
    const result = await git.run({ args: [], repository: 'flood', timeoutMs: CALL_LIMIT_MS, capBytes: 100, onCap: 'truncate' })
    await allClosed(git, 'flood')
    expect({ length: result.stdout.length, truncated: result.truncated }).toEqual({ length: 100, truncated: true })
  })

  it("writes the call's input to the child", async () => {
    const result = await standIn('stdin').run({
      args: [],
      repository: null,
      timeoutMs: CALL_LIMIT_MS,
      capBytes: 4096,
      input: Buffer.from('hello'),
    })
    expect(result.stdout.toString()).toBe('hello')
  })

  it('ignores a child that exits before it has read its input', async () => {
    const result = await standIn('exit:0').run({
      args: [],
      repository: null,
      timeoutMs: CALL_LIMIT_MS,
      capBytes: 4096,
      input: Buffer.alloc(8388608),
    })
    expect(result.code).toBe(0)
  })

  it('rejects for a command that cannot be spawned', async () => {
    await expect(
      runner({ command: [temp.resolve('no-git-here')] }).run({ args: [], repository: null, timeoutMs: CALL_LIMIT_MS, capBytes: 4096 })
    ).rejects.toThrow('ENOENT')
  })

  it('counts a call naming a repository while its child runs', async () => {
    const git = standIn('exit:0')
    const pending = git.run({ args: [], repository: 'r1', timeoutMs: CALL_LIMIT_MS, capBytes: 4096 })
    const during = git.inFlight('r1')
    await pending
    expect({ during, after: git.inFlight('r1') }).toEqual({ during: 1, after: 0 })
  })

  it('refuses a call naming a closing repository before it spawns', async () => {
    const git = standIn('exit:0')
    git.close('r1')
    const refusal = git.run({ args: [], repository: 'r1', timeoutMs: CALL_LIMIT_MS, capBytes: 4096 }).catch((error: unknown) => error)
    expect({ closing: git.closing('r1'), refused: isRepositoryClosing(await refusal) }).toEqual({ closing: true, refused: true })
  })

  it('runs calls again once a repository is reopened', async () => {
    const git = standIn('exit:0')
    git.close('r1')
    git.reopen('r1')
    expect((await git.run({ args: [], repository: 'r1', timeoutMs: CALL_LIMIT_MS, capBytes: 4096 })).code).toBe(0)
  })

  it('tells a refusal for closing from any other error', () => {
    expect([isRepositoryClosing(new Error('git-timed-out')), isRepositoryClosing('repository-closing')]).toEqual([false, false])
  })

  it('spawns a streamed call and counts it until it closes', async () => {
    const git = standIn('stdin')
    const child = git.spawn({ args: [], repository: 'r2', input: true })
    const during = git.inFlight('r2')
    child.stdin?.end('x')
    await closed(child)
    expect({ during, after: git.inFlight('r2') }).toEqual({ during: 1, after: 0 })
  })

  it('spawns a streamed call without input', async () => {
    const child = standIn('exit:0').spawn({ args: [], repository: null, input: false })
    expect({ stdin: child.stdin, code: await closed(child) }).toEqual({ stdin: null, code: 0 })
  })

  it('gives the outbound route to a call that contacts a remote and to no other', async () => {
    const git = runner()
    const remote = await git.run({
      args: ['config', '--get', 'http.proxy'],
      repository: null,
      timeoutMs: CALL_LIMIT_MS,
      capBytes: 4096,
      outbound: true,
    })
    const local = await git.run({ args: ['config', '--get', 'http.proxy'], repository: null, timeoutMs: CALL_LIMIT_MS, capBytes: 4096 })
    expect({ remote: remote.stdout.toString().trim(), local: local.code }).toEqual({ remote: 'http://proxy.internal:3128', local: 1 })
  })

  it("lists Forge's pairs and nothing of the host's in a child's configuration", async () => {
    const result = await runner().run({
      args: ['config', '--list', '--show-origin'],
      repository: null,
      timeoutMs: CALL_LIMIT_MS,
      capBytes: 65536,
    })
    const lines = result.stdout.toString().trim().split(/\r?\n/)
    expect({ count: lines.length, origins: [...new Set(lines.map((line) => line.split('\t')[0]))] }).toEqual({
      count: 13,
      origins: ['command line:'],
    })
  })

  it("ends a real upload-pack the platform's own way so its directory can be renamed", async () => {
    const repository = temp.resolve('repositories', 'r3.git')
    // why: no test's time limit can end a call that blocks the thread
    execFileSync('git', ['init', '--bare', '--quiet', repository], { timeout: 20000 })
    const events: ServiceEvent[] = []
    const git = runner({ report: (event) => events.push(event) })
    const child = git.spawn({ args: ['upload-pack', '--stateless-rpc', repository], repository: 'r3', input: true })
    child.stdout?.resume()
    const ended = closed(child)
    git.end(child)
    await ended
    renameSync(repository, temp.resolve('trash', 'r3.git'))
    // why: a child that had to be given up on is reported, so no report says the platform's own way ended it; how long that took is the machine's business
    expect(events).toEqual([])
  })

  it("ends what a child started along with it, the platform's own way", async () => {
    const idFile = temp.resolve('started.pid')
    const git = runner({ command: [process.execPath, STAND_IN, `parent:${idFile}`] })
    const child = git.spawn({ args: [], repository: null, input: false })
    child.stdout?.resume()
    const ended = closed(child)
    const started = await waitUntil(() => (existsSync(idFile) ? Number(readFileSync(idFile, 'utf8')) : 0), { timeout: WAIT_MS })
    git.end(child)
    // why: the child's output closes only once nothing it started holds it, which a signal to the child alone was measured never to bring about
    await ended
    expect(await waitUntil(() => hasEnded(started), { timeout: WAIT_MS })).toBe(true)
  })

  it('signals the group a child leads through the function it is given, off Windows', () => {
    const signalGroup = jest.fn()
    const timers: (() => void)[] = []
    const git = runner({
      platform: 'linux',
      signalGroup,
      clock: { now: () => 0, setTimeout: (callback) => timers.push(callback), clearTimeout: () => undefined },
    })
    git.end({ pid: 4242, exitCode: null, signalCode: null, once: () => undefined } as unknown as ChildProcess)
    timers.forEach((fire) => fire())
    expect(signalGroup.mock.calls).toEqual([
      [4242, 'SIGTERM'],
      [4242, 'SIGKILL'],
    ])
  })

  it('ends a child the Windows way by its tree kill alone when that closes it, on every platform', async () => {
    const events: ServiceEvent[] = []
    const ends: Promise<unknown>[] = []
    const git = runner({
      command: [process.execPath, STAND_IN, 'silent'],
      platform: 'win32',
      // how: the stand-in for taskkill ends the one process and settles once it has closed, as a tree kill that worked
      killTree: async (pid) => {
        process.kill(pid, 'SIGKILL')
        await ends[0]
      },
      report: (event) => events.push(event),
    })
    const child = git.spawn({ args: [], repository: null, input: false })
    ends.push(closed(child))
    git.end(child)
    await ends[0]
    expect({ killedItself: child.killed, events }).toEqual({ killedItself: false, events: [] })
  })

  it('ends a child the Windows way by killing it itself when the tree kill leaves it open, on every platform', async () => {
    const events: ServiceEvent[] = []
    const git = runner({
      command: [process.execPath, STAND_IN, 'silent'],
      platform: 'win32',
      killTree: async () => undefined,
      report: (event) => events.push(event),
    })
    const child = git.spawn({ args: [], repository: null, input: false })
    const ended = closed(child)
    git.end(child)
    await ended
    expect({ killedItself: child.killed, events }).toEqual({ killedItself: true, events: [] })
  })

  it('ends a child the Windows way when the tree kill cannot start for want of a system root, on every platform', async () => {
    const git = runner({ command: [process.execPath, STAND_IN, 'silent'], platform: 'win32', killTree: defaultKillTree(undefined) })
    const child = git.spawn({ args: [], repository: null, input: false })
    const ended = closed(child)
    git.end(child)
    await ended
    expect(child.killed).toBe(true)
  })
})
