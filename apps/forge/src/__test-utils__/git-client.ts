import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

/** What a Git call printed and how it ended. */
export interface GitOutcome {
  /** Its exit code, or `null` when it was killed. */
  readonly code: number | null
  /** Its standard output. */
  readonly stdout: string
  /** Its standard error. */
  readonly stderr: string
}

/** How one call differs from a call in the client's home without a credential. */
export interface GitCall {
  /** The directory the call runs in; the client's home when omitted. */
  readonly cwd?: string
  /** A token sent as the password of `Authorization: Basic` on every request; no header when omitted. */
  readonly token?: string
}

/** A Git client isolated from the machine's configuration. */
export interface GitClient {
  /** Runs Git and answers how it ended, whatever its exit code. */
  run(args: readonly string[], call?: GitCall): Promise<GitOutcome>
  /** Runs Git and answers its standard output without its last line feed; a call that fails throws with what Git printed. */
  ok(args: readonly string[], call?: GitCall): Promise<string>
}

/** The calls still running, so that a suite that fails early can end them. */
const running = createSet<ChildProcess>()

/**
 * Ends every Git call a suite left running, each with the helpers it started.
 */
export function killGitCalls(): void {
  for (const child of [...running]) {
    // how: each call leads a process group of its own, and a negative id names the group
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) process.kill(-child.pid, 'SIGKILL')
  }
}

/**
 * Builds a Git client with an environment of its own: no system configuration, an empty global one, no prompt, no credential helper, and
 * a token sent as Basic credentials through `GIT_CONFIG_COUNT`. Its calls never block the process, since what they talk to may live in it.
 *
 * @param home - A directory for its empty global configuration, which exists.
 * @returns Runs and checks Git calls in that environment.
 */
export function gitClient(home: string): GitClient {
  const configuration = join(home, 'gitconfig')
  writeFileSync(configuration, '')
  const environment = (token: string | undefined): NodeJS.ProcessEnv => ({
    PATH: process.env['PATH'],
    HOME: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: configuration,
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'Spec',
    GIT_AUTHOR_EMAIL: 'spec@example.com',
    GIT_COMMITTER_NAME: 'Spec',
    GIT_COMMITTER_EMAIL: 'spec@example.com',
    GIT_CONFIG_COUNT: token === undefined ? '1' : '2',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    ...(token === undefined
      ? {}
      : {
          GIT_CONFIG_KEY_1: 'http.extraHeader',
          GIT_CONFIG_VALUE_1: `Authorization: Basic ${Buffer.from(`x:${token}`).toString('base64')}`,
        }),
  })
  const run = (args: readonly string[], call: GitCall = {}): Promise<GitOutcome> =>
    createPromise((resolve, reject) => {
      const child = spawn('git', [...args], {
        cwd: call.cwd ?? home,
        env: environment(call.token),
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
      })
      running.add(child)
      let stdout = ''
      let stderr = ''
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
      child.once('error', reject)
      child.once('close', (code) => {
        running.delete(child)
        resolve({ code, stdout, stderr })
      })
    })
  return {
    run,
    ok: async (args, call) => {
      const outcome = await run(args, call)
      if (outcome.code !== 0) throw createError(`git ${args.join(' ')} exited with ${outcome.code}:\n${outcome.stderr}`)
      return outcome.stdout.replace(/\r?\n$/, '')
    },
  }
}
