import type { ChildProcess } from 'node:child_process'
import type { FakeChildProcess } from '@hyperfrontend/testing/process'
import type { Spawn } from './execute'
import type { PlanTask } from './model'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { createFakeChildProcess } from '@hyperfrontend/testing/process'
import { executeTask, logPathOf, needsShell, replayLines, runCommand } from './execute'

const directory = useTempDir({ prefix: 'execute-' })

/** A command that runs until something ends it. */
const LINGERING = ['node', '-e', 'setTimeout(() => undefined, 60000)']

/** How long two processes started one from the other are given to come up: seconds on a loaded runner. */
const STARTING = { timeout: 20_000, interval: 25 }

/** How long a tree of processes is given to be gone after it was ended. */
const ENDING = { timeout: 10_000, interval: 25 }

/**
 * Pauses.
 *
 * @param ms - How long, in milliseconds
 * @returns Resolves after the pause
 */
function pause(ms: number): Promise<void> {
  return createPromise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * A process boundary that starts the command for real, without a shell, and records each start.
 *
 * @param started - Receives every child started, in order
 * @returns The boundary
 */
function recordingSpawn(started: ChildProcess[]): Spawn {
  return (command, args, spawnOptions) => {
    const child = spawn(command, args, { ...spawnOptions, shell: false })
    started.push(child)
    return child
  }
}

/** A command whose process the test drives: it prints, exits and closes only when told to. */
interface Unclosing {
  /** The stand-in process of the command. */
  readonly child: FakeChildProcess
  /** The process boundary that answers the stand-in, and records a `taskkill` in place of starting it. */
  readonly spawn: Spawn
  /** The arguments of every `taskkill` asked for. */
  readonly taskkills: unknown[]
  /** The signals sent to the command's process group, in order. */
  readonly signals: unknown[]
  /** How many times the run let go of the process, so that it no longer holds the run open. */
  readonly released: () => number
  /** Records a signal to the process group in place of sending it. */
  readonly kill: (pid: number, signal: NodeJS.Signals) => void
}

/**
 * A command that never closes by itself, as one whose output pipes a process outside the stopped tree holds open.
 *
 * @returns The stand-in process, the boundary answering it and what stopping it asked for
 */
function unclosing(): Unclosing {
  let released = 0
  const child = createFakeChildProcess()
  const process = Object.assign(child, { unref: () => void (released += 1) }) as unknown as ChildProcess
  const taskkills: unknown[] = []
  const signals: unknown[] = []
  return {
    child,
    taskkills,
    signals,
    released: () => released,
    spawn: (command, args) => {
      if (command !== 'taskkill') return process
      taskkills.push(args)
      return { on: () => undefined } as unknown as ChildProcess
    },
    kill: (pid, signal) => void signals.push([pid === -(child.pid as number) ? 'group' : pid, signal]),
  }
}

/**
 * A task running a Node.js one-liner.
 *
 * @param script - The one-liner
 * @param fields - The fields that differ from the default task
 * @returns A task running the one-liner on Linux
 */
function nodeTask(script: string, fields: Partial<PlanTask> = {}): PlanTask {
  return {
    id: 'lib-a:build',
    project: 'lib-a',
    target: 'build',
    environment: 'linux',
    needs: [],
    weight: 'light',
    reasons: [],
    command: ['node', '-e', script],
    env: {},
    ...fields,
  }
}

describe('runCommand', () => {
  it('captures what the command printed, in order', async () => {
    const result = await runCommand(['node', '-e', 'process.stdout.write("one\\n"); process.stderr.write("two\\n")'], {
      cwd: directory.path,
    })
    expect({ exitCode: result.exitCode, stdout: result.stdout, stderr: result.stderr, output: result.output }).toEqual({
      exitCode: 0,
      stdout: 'one\n',
      stderr: 'two\n',
      output: 'one\ntwo\n',
    })
  })

  it('reports the exit code of a failure', async () => {
    expect((await runCommand(['node', '-e', 'process.exit(3)'], { cwd: directory.path })).exitCode).toBe(3)
  })

  it('passes the environment and the working directory', async () => {
    const result = await runCommand(['node', '-e', 'process.stdout.write(process.env.HF_PROBE + " " + process.cwd())'], {
      cwd: directory.path,
      env: { HF_PROBE: 'yes' },
    })
    expect(result.stdout).toBe(`yes ${directory.path}`)
  })

  it('reports a command that cannot start', async () => {
    const result = await runCommand(['definitely-not-a-command-' + process.pid], { cwd: directory.path })
    expect({ exitCode: result.exitCode, error: result.error?.includes('ENOENT') }).toEqual({ exitCode: null, error: true })
  })

  it('ends a command that outlives its time limit', async () => {
    const result = await runCommand(LINGERING, { cwd: directory.path, timeoutMs: 50 })
    expect({ timedOut: result.timedOut, ended: result.signal !== null || result.exitCode !== 0 }).toEqual({ timedOut: true, ended: true })
  })

  it('ends a command when the signal aborts', async () => {
    const controller = new AbortController()
    const pending = runCommand(LINGERING, { cwd: directory.path, signal: controller.signal })
    controller.abort()
    const result = await pending
    expect(result.signal !== null || result.exitCode !== 0).toBe(true)
  })

  it('ends the processes a command started when the signal aborts', async () => {
    const beat = join(directory.path, 'beat.txt')
    const grandchild = join(directory.path, 'grandchild.cjs')
    const parent = join(directory.path, 'parent.cjs')
    writeFileSync(
      grandchild,
      `let beats = 0\nsetInterval(() => require('node:fs').writeFileSync(${stringify(beat)}, \`\${++beats}\`), 20)\n`
    )
    writeFileSync(
      parent,
      `require('node:child_process').spawn(process.execPath, [${stringify(grandchild)}], { stdio: 'ignore' })\nsetInterval(() => undefined, 1000)\n`
    )
    const controller = new AbortController()
    const pending = runCommand(['node', parent], { cwd: directory.path, signal: controller.signal })
    await waitUntil(() => existsSync(beat), STARTING)
    controller.abort()
    await pending
    // how: the grandchild writes every 20 ms while it lives, so it has ended once the file stays as it was for fifteen of those; ending a tree takes a moment that depends on the platform and the load, so the check is repeated until it holds
    const silent = async (): Promise<boolean> => {
      const seen = readFileSync(beat, 'utf8')
      await pause(300)
      return readFileSync(beat, 'utf8') === seen
    }
    await waitUntil(silent, ENDING)
    expect(await silent()).toBe(true)
  })

  it('starts the command as the leader of its own process group on POSIX', async () => {
    const options: unknown[] = []
    await runCommand(['node', '-e', '1'], {
      cwd: directory.path,
      platform: 'linux',
      spawn: (command, args, spawnOptions) => {
        options.push(spawnOptions.detached)
        return spawn(command, args, spawnOptions)
      },
    })
    expect(options).toEqual([true])
  })

  it('signals the process group of the command on POSIX', async () => {
    const started: ChildProcess[] = []
    const signals: unknown[] = []
    const controller = new AbortController()
    const pending = runCommand(LINGERING, {
      cwd: directory.path,
      platform: 'linux',
      signal: controller.signal,
      spawn: recordingSpawn(started),
      kill: (pid, signal) => {
        signals.push([pid, signal])
        started[0]?.kill(signal)
      },
    })
    controller.abort()
    await pending
    expect(signals).toEqual([[-(started[0]?.pid as number), 'SIGTERM']])
  })

  it('takes a process group that is already gone as ended', async () => {
    const started: ChildProcess[] = []
    const controller = new AbortController()
    const pending = runCommand(LINGERING, {
      cwd: directory.path,
      platform: 'linux',
      signal: controller.signal,
      spawn: recordingSpawn(started),
      kill: () => {
        started[0]?.kill('SIGTERM')
        throw new Error('kill ESRCH')
      },
    })
    controller.abort()
    expect((await pending).error).toBeNull()
  })

  it('signals nothing for a command that never started', async () => {
    const signals: unknown[] = []
    const controller = new AbortController()
    const pending = runCommand(['definitely-not-a-command-' + process.pid], {
      cwd: directory.path,
      platform: 'linux',
      signal: controller.signal,
      kill: (pid, signal) => signals.push([pid, signal]),
    })
    controller.abort()
    await pending
    expect(signals).toEqual([])
  })

  it('ends the process tree through taskkill on Windows', async () => {
    const started: ChildProcess[] = []
    const requests: unknown[] = []
    const controller = new AbortController()
    const pending = runCommand(LINGERING, {
      cwd: directory.path,
      platform: 'win32',
      signal: controller.signal,
      spawn: (command, args, spawnOptions) => {
        if (command !== 'taskkill') return recordingSpawn(started)(command, args, spawnOptions)
        requests.push([command, args])
        started[0]?.kill('SIGTERM')
        // why: a taskkill that cannot start must not crash the run, so the stand-in reports an error as soon as one is listened for
        return {
          on: (_event: string, listener: (error: Error) => void) => listener(new Error('spawn taskkill ENOENT')),
        } as unknown as ChildProcess
      },
    })
    controller.abort()
    await pending
    expect(requests).toEqual([['taskkill', ['/pid', `${started[0]?.pid}`, '/T', '/F']]])
  })

  it('never starts a command whose signal is already aborted', async () => {
    const started: ChildProcess[] = []
    const controller = new AbortController()
    controller.abort()
    const result = await runCommand(['node', '-e', 'process.stdout.write("ran")'], {
      cwd: directory.path,
      signal: controller.signal,
      spawn: recordingSpawn(started),
    })
    expect({ started: started.length, exitCode: result.exitCode, error: result.error }).toEqual({ started: 0, exitCode: null, error: null })
  })

  it('starts a command directly on Windows, its arguments unquoted', async () => {
    const options: unknown[] = []
    await runCommand(['node', '-e', 'process.stdout.write("a b")'], {
      cwd: directory.path,
      platform: 'win32',
      spawn: (command, args, spawnOptions) => {
        options.push([command, args, spawnOptions.shell, spawnOptions.detached])
        return spawn(command, args, { ...spawnOptions, shell: false })
      },
    })
    expect(options).toEqual([['node', ['-e', 'process.stdout.write("a b")'], false, false]])
  })

  it('launches a shim through a shell on Windows as one quoted line with no argument array', async () => {
    const options: unknown[] = []
    await runCommand(['npx', '-p', 'a b'], {
      cwd: directory.path,
      platform: 'win32',
      spawn: (command, args, spawnOptions) => {
        options.push([command, args, spawnOptions.shell])
        return spawn('node', ['-e', '1'], { ...spawnOptions, shell: false })
      },
    })
    expect(options).toEqual([['npx -p ^"a^ b^"', [], true]])
  })
})

describe('runCommand on a command that never closes', () => {
  it('settles at the end of the grace after its time limit, with what it printed', async () => {
    const { child, spawn, kill } = unclosing()
    const pending = runCommand(LINGERING, { cwd: directory.path, platform: 'linux', timeoutMs: 20, graceMs: 20, spawn, kill })
    child.writeStdout('so far\n')
    expect(await pending).toEqual({
      exitCode: null,
      signal: null,
      output: 'so far\n',
      stdout: 'so far\n',
      stderr: '',
      timedOut: true,
      error: null,
    })
  })

  it('sends the process group SIGTERM at the time limit and SIGKILL at the end of the grace on POSIX', async () => {
    const { spawn, kill, signals } = unclosing()
    await runCommand(LINGERING, { cwd: directory.path, platform: 'linux', timeoutMs: 10, graceMs: 10, spawn, kill })
    expect(signals).toEqual([
      ['group', 'SIGTERM'],
      ['group', 'SIGKILL'],
    ])
  })

  it('answers the exit code of a process that exited and left its pipes open', async () => {
    const { child, spawn, kill } = unclosing()
    child.exitCode = 0
    const result = await runCommand(LINGERING, { cwd: directory.path, platform: 'linux', timeoutMs: 10, graceMs: 10, spawn, kill })
    expect({ exitCode: result.exitCode, timedOut: result.timedOut }).toEqual({ exitCode: 0, timedOut: true })
  })

  it('settles at the end of the grace after an abort', async () => {
    const { spawn, kill, signals } = unclosing()
    const controller = new AbortController()
    const pending = runCommand(LINGERING, { cwd: directory.path, platform: 'linux', signal: controller.signal, graceMs: 10, spawn, kill })
    controller.abort()
    const result = await pending
    expect({ timedOut: result.timedOut, exitCode: result.exitCode, signals }).toEqual({
      timedOut: false,
      exitCode: null,
      signals: [
        ['group', 'SIGTERM'],
        ['group', 'SIGKILL'],
      ],
    })
  })

  it('keeps one grace for a command stopped by the signal and then by its time limit', async () => {
    const { spawn, kill, signals } = unclosing()
    const controller = new AbortController()
    const pending = runCommand(LINGERING, {
      cwd: directory.path,
      platform: 'linux',
      signal: controller.signal,
      timeoutMs: 10,
      graceMs: 40,
      spawn,
      kill,
    })
    controller.abort()
    await pending
    expect(signals).toEqual([
      ['group', 'SIGTERM'],
      ['group', 'SIGTERM'],
      ['group', 'SIGKILL'],
    ])
  })

  it('closes its side of the output pipes when it settles without the close', async () => {
    const { child, spawn, kill } = unclosing()
    await runCommand(LINGERING, { cwd: directory.path, platform: 'linux', timeoutMs: 10, graceMs: 10, spawn, kill })
    expect({ stdout: child.stdout.destroyed, stderr: child.stderr.destroyed }).toEqual({ stdout: true, stderr: true })
  })

  it('lets go of the process it settled without, so one that never exits does not hold the run open', async () => {
    const { spawn, kill, released } = unclosing()
    await runCommand(LINGERING, { cwd: directory.path, platform: 'linux', timeoutMs: 10, graceMs: 10, spawn, kill })
    expect(released()).toBe(1)
  })

  it('asks taskkill once on Windows, and not again at the end of the grace', async () => {
    const { child, spawn, taskkills } = unclosing()
    await runCommand(LINGERING, { cwd: directory.path, platform: 'win32', timeoutMs: 10, graceMs: 10, spawn })
    expect(taskkills).toEqual([['/pid', `${child.pid}`, '/T', '/F']])
  })

  it('hands each chunk on as it arrives, before the process ends', async () => {
    const { child, spawn, kill } = unclosing()
    const seen: string[] = []
    const pending = runCommand(LINGERING, { cwd: directory.path, platform: 'linux', spawn, kill, onOutput: (text) => seen.push(text) })
    child.writeStdout('one\n')
    child.writeStderr('two\n')
    for (let waited = 0; seen.length < 2 && waited < 5000; waited += 5) await pause(5)
    const before = [...seen].sort()
    child.exit(0)
    await pending
    expect(before).toEqual(['one\n', 'two\n'])
  })
})

describe('needsShell', () => {
  it('asks for a shell for npm and npx on Windows', () => {
    expect([needsShell(['npm', 'view'], 'win32'), needsShell(['npx', '-y'], 'win32')]).toEqual([true, true])
  })

  it('starts everything else directly', () => {
    expect([needsShell(['node', '-e', '1'], 'win32'), needsShell(['npx', '-y'], 'linux')]).toEqual([false, false])
  })
})

describe('logPathOf', () => {
  it('names the log after the task under the directory', () => {
    expect(logPathOf(nodeTask('', { id: 'lib-a:smoke-floor' }), '.hf/pipeline/logs')).toBe('.hf/pipeline/logs/lib-a__smoke-floor.log')
  })
})

describe('executeTask', () => {
  it("leaves the withheld names out of the task's environment, those set on top included", async () => {
    await executeTask(nodeTask('process.stdout.write(String(process.env.HF_KEEP) + " " + String(process.env.HF_SECRET))'), {
      root: directory.path,
      logDirectory: 'logs',
      env: { HF_KEEP: 'kept', HF_SECRET: 'held' },
      withhold: ['HF_SECRET'],
    })
    expect(readFileSync(join(directory.path, 'logs/lib-a__build.log'), 'utf8')).toBe('kept undefined')
  })

  it('writes the log and reports success', async () => {
    const outcome = await executeTask(nodeTask('process.stdout.write("built")'), { root: directory.path, logDirectory: 'logs' })
    expect({ outcome, log: readFileSync(join(directory.path, 'logs/lib-a__build.log'), 'utf8') }).toEqual({
      outcome: { outcome: 'success', exitCode: 0, log: 'logs/lib-a__build.log', detail: null },
      log: 'built',
    })
  })

  it('reports a failure with its exit code', async () => {
    expect(await executeTask(nodeTask('process.exit(2)'), { root: directory.path, logDirectory: 'logs' })).toEqual({
      outcome: 'failure',
      exitCode: 2,
      log: 'logs/lib-a__build.log',
      detail: null,
    })
  })

  it('reports a command that cannot start', async () => {
    const outcome = await executeTask(nodeTask('', { command: ['definitely-not-a-command-' + process.pid] }), {
      root: directory.path,
      logDirectory: 'logs',
    })
    expect({ outcome: outcome.outcome, exitCode: outcome.exitCode, detail: outcome.detail?.includes('ENOENT') }).toEqual({
      outcome: 'failure',
      exitCode: null,
      detail: true,
    })
  })

  it('reports a cancellation', async () => {
    const controller = new AbortController()
    const pending = executeTask(nodeTask('setTimeout(() => undefined, 60000)'), {
      root: directory.path,
      logDirectory: 'logs',
      signal: controller.signal,
    })
    controller.abort()
    expect((await pending).outcome).toBe('cancelled')
  })

  it('ends a task that outlives its time limit as a failure naming the limit, with the log it wrote so far', async () => {
    const { child, spawn } = unclosing()
    const pending = executeTask(nodeTask(''), {
      root: directory.path,
      logDirectory: 'logs',
      platform: 'win32',
      spawn,
      timeoutMs: 30,
      graceMs: 10,
    })
    child.writeStdout('so far\n')
    expect({ outcome: await pending, log: readFileSync(join(directory.path, 'logs/lib-a__build.log'), 'utf8') }).toEqual({
      outcome: { outcome: 'failure', exitCode: null, log: 'logs/lib-a__build.log', detail: 'time-limit: did not end within 0.0005 min' },
      log: 'so far\n',
    })
  })

  it('fails a task its time limit ended although its process exited with zero', async () => {
    const { child, spawn } = unclosing()
    child.exitCode = 0
    const options = { root: directory.path, logDirectory: 'logs', platform: 'win32', spawn, timeoutMs: 10, graceMs: 10 }
    expect(await executeTask(nodeTask(''), options)).toEqual(expect.objectContaining({ outcome: 'failure', exitCode: null }))
  })

  it('holds what a task printed in its log before the task ends', async () => {
    const { child, spawn } = unclosing()
    const file = join(directory.path, 'logs/lib-a__build.log')
    const pending = executeTask(nodeTask(''), { root: directory.path, logDirectory: 'logs', platform: 'win32', spawn })
    child.writeStdout('first\n')
    for (let waited = 0; readFileSync(file, 'utf8') === '' && waited < 5000; waited += 5) await pause(5)
    const before = readFileSync(file, 'utf8')
    child.exit(0)
    await pending
    expect(before).toBe('first\n')
  })

  it('creates the log before the task starts', async () => {
    const present: boolean[] = []
    await executeTask(nodeTask('1'), {
      root: directory.path,
      logDirectory: 'early',
      spawn: (command, args, spawnOptions) => {
        present.push(existsSync(join(directory.path, 'early/lib-a__build.log')))
        return spawn(command, args, spawnOptions)
      },
    })
    expect(present).toEqual([true])
  })

  it('gives the task its own environment on top of the run environment', async () => {
    await executeTask(nodeTask('process.stdout.write(process.env.CI + process.env.HF_DIST)', { env: { HF_DIST: 'dist/libs/a' } }), {
      root: directory.path,
      logDirectory: 'logs',
      env: { CI: '1' },
    })
    expect(readFileSync(join(directory.path, 'logs/lib-a__build.log'), 'utf8')).toBe('1dist/libs/a')
  })
})

describe('replayLines', () => {
  /** How a CI host the specs stand for folds a block. */
  const host = { group: (heading: string, body: readonly string[]) => [`[ ${heading}`, ...body, ']'], annotation: null }

  it("folds the log as the CI host's log folds a block", () => {
    expect(replayLines('lib-a:build (success, 3s)', 'one\ntwo\n', host)).toEqual(['[ lib-a:build (success, 3s)', 'one', 'two', ']'])
  })

  it('heads the log plainly off a host', () => {
    expect(replayLines('lib-a:build (success, 3s)', 'one', null)).toEqual(['── lib-a:build (success, 3s)', 'one'])
  })

  it('folds only the heading for an empty log', () => {
    expect(replayLines('lib-a:build (skipped)', '', host)).toEqual(['[ lib-a:build (skipped)', ']'])
  })
})
