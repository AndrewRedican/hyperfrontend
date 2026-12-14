import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

// note: The longest a blocking Git call may take. No test's time limit can end a call that blocks the thread, so the call ends itself.
const LOCAL_TIMEOUT_MS = 20000

/** What a Git client printed and how it ended. */
export interface GitOutcome {
  /** Its exit code. */
  readonly code: number | null
  /** Its standard output. */
  readonly stdout: string
  /** Its standard error. */
  readonly stderr: string
}

/** A Git client of its own, isolated from the host's configuration. */
export interface GitClient {
  /**
   * Runs Git with a token sent as Basic credentials, or without one, without blocking the process: an instance in it must answer. The
   * input given is what it reads; a call of this kind has no time limit of its own, so it is also how a fixture runs work that a loaded
   * machine takes long over.
   */
  run(args: readonly string[], token?: string | null, cwd?: string, input?: string): Promise<GitOutcome>
  /**
   * Runs Git locally, blocking, for at most 20 s and throwing past that: for work on a working tree that talks to no instance. The
   * variables given are added to its environment, which is how a fixture dates what it writes, and the input given is what it reads,
   * which is how a fixture writes many entries or commits in one call.
   */
  local(args: readonly string[], cwd: string, variables?: Readonly<Record<string, string>>, input?: string): GitOutcome
  /** Writes a history in a working tree: commits of the files given, each with its message. */
  commit(cwd: string, files: Readonly<Record<string, string | Buffer>>, message: string): void
}

/**
 * Builds a Git client with its own environment: no system or global configuration, no prompt, and a token sent as
 * `Authorization: Basic` through `GIT_CONFIG_COUNT`, as the consumer e2e drives it.
 *
 * @param home - A directory for its empty global configuration.
 * @returns A client whose calls never read the host's configuration.
 *
 * @example A clone with a token
 * ```typescript
 * const client = gitClient(temp.resolve('client'))
 * client.run(['clone', `${forge.origin}/acme/widgets.git`, 'checkout'], token, temp.path)
 * ```
 */
export function gitClient(home: string): GitClient {
  const global = join(home, 'gitconfig')
  writeFileSync(global, '')
  const env = (token: string | null): NodeJS.ProcessEnv => ({
    PATH: process.env['PATH'],
    ...(process.platform === 'win32' ? { SystemRoot: process.env['SystemRoot'], TEMP: process.env['TEMP'], TMP: process.env['TMP'] } : {}),
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: global,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_AUTHOR_NAME: 'Spec',
    GIT_AUTHOR_EMAIL: 'spec@example.com',
    GIT_COMMITTER_NAME: 'Spec',
    GIT_COMMITTER_EMAIL: 'spec@example.com',
    ...(token === null
      ? { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'credential.helper', GIT_CONFIG_VALUE_0: '' }
      : {
          GIT_CONFIG_COUNT: '2',
          GIT_CONFIG_KEY_0: 'credential.helper',
          GIT_CONFIG_VALUE_0: '',
          GIT_CONFIG_KEY_1: 'http.extraHeader',
          GIT_CONFIG_VALUE_1: `Authorization: Basic ${Buffer.from(`x:${token}`).toString('base64')}`,
        }),
  })
  const local = (args: readonly string[], cwd: string, variables: Readonly<Record<string, string>> = {}, input?: string): GitOutcome => {
    const result = spawnSync('git', [...args], {
      cwd,
      ...(input === undefined ? {} : { input }),
      env: { ...env(null), ...variables },
      encoding: 'utf8',
      maxBuffer: 268435456,
      timeout: LOCAL_TIMEOUT_MS,
    })
    // why: a call that timed out or never started has no exit code, and going on would fail the test far from its cause
    if (result.error !== undefined) throw result.error
    return { code: result.status, stdout: result.stdout, stderr: result.stderr }
  }
  return {
    local,
    run: (args, token = null, cwd = home, input = undefined) =>
      createPromise<GitOutcome>((resolve) => {
        const child = spawn('git', [...args], { cwd, env: env(token) })
        if (input !== undefined) child.stdin.end(input)
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString()))
        child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()))
        child.on('close', (code) => resolve({ code, stdout, stderr }))
      }),
    commit: (cwd, files, message) => {
      for (const [name, content] of entries(files)) writeFileSync(join(cwd, name), content)
      local(['add', '.'], cwd)
      local(['commit', '--quiet', '-m', message], cwd)
    },
  }
}
