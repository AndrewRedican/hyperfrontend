/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * A repository a spec pushes from, isolated from the machine's Git: no system configuration, an
 * empty global one, no host variables, and a credential helper of its own that answers a fixed
 * token, so a runner's own helper never answers. Its remote has an address on a host the specs
 * declare, `git@code.test:acme/app.git`, and Git reaches it through a stand-in for SSH that serves
 * a bare repository beside it. A helper that hangs holds a connection to the spec, and ends when
 * the spec closes it, so it never outlives the test that started it.
 *
 * @module change-requests/__test-utils__/repository
 */

import type { AddressInfo, Server, Socket } from 'node:net'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:net'
import { posix, sep } from 'node:path'
import { afterEach, beforeEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise, promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'

/** The token the repository's credential helper answers. */
export const HELPER_TOKEN = 'helper-token'

/** The remote's address. */
export const REMOTE_URL = 'git@code.test:acme/app.git'

/** What a credential helper of a spec does. */
export type HelperAnswer = 'token' | 'nothing' | 'fails'

/** A credential helper that never answers: it holds a connection to the spec until its process is ended or the test ends. */
export interface HungHelper {
  /** Settles once Git has started the helper and it has connected. */
  readonly started: Promise<void>
  /** Settles once the helper's process has ended, which closes its connection. */
  readonly ended: Promise<void>
}

/** A repository on its feature branch, one commit ahead of a main branch both sides hold. */
export interface Repository {
  /** The working repository, absolute. */
  readonly root: string
  /** The bare repository the remote serves, absolute. */
  readonly bare: string
  /** Runs Git in the working repository and answers what it printed, trimmed; throws when Git fails. */
  git(args: readonly string[]): string
  /** Commits a change of its own and answers the commit. */
  commit(subject: string, body?: string): string
  /** Makes the credential helper answer as a case needs. */
  helper(answer: HelperAnswer): void
  /** Makes the credential helper hang, connected to the spec, until its process is ended or the test ends. */
  hang(): Promise<HungHelper>
  /** Writes the repository's `hooks.config.ts`. */
  configure(config: unknown): void
}

/** The variables of the machine that would reach Git or a host's adapter. */
const MACHINE_VARIABLES = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_SSH_COMMAND',
  'GIT_ASKPASS',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GITLAB_TOKEN',
  'FORGEJO_TOKEN',
  'FORGEJO_SERVER_URL',
  'FORGEJO_API_URL',
]

/** What each helper does when Git asks it for a credential. */
const HELPERS: Readonly<Record<HelperAnswer, string>> = {
  token: `!f() { test "$1" = get && printf 'username=token\\npassword=${HELPER_TOKEN}\\n'; }; f`,
  nothing: '!f() { :; }; f',
  fails: '!f() { exit 3; }; f',
}

/**
 * The hanging helper: it connects to the spec on loopback and ends when that connection closes,
 * whichever side closes it.
 *
 * @param port - The port the spec listens on
 * @returns The script's text
 */
function hangScript(port: number): string {
  return [
    "import { connect } from 'node:net'",
    `const socket = connect(${port}, '127.0.0.1')`,
    "socket.on('error', () => process.exit(1)).on('close', () => process.exit(0)).resume()",
    '',
  ].join('\n')
}

/**
 * The stand-in for SSH: Git starts it with a host and the service to run, and it runs that
 * service on the bare repository.
 *
 * @param bare - The bare repository
 * @returns The script's text
 */
function sshScript(bare: string): string {
  return [
    "import { spawnSync } from 'node:child_process'",
    "const service = process.argv[process.argv.length - 1].split(' ')[0].slice('git-'.length)",
    `const { status } = spawnSync('git', [service, ${stringify(bare)}], { stdio: 'inherit' })`,
    'process.exit(status ?? 1)',
    '',
  ].join('\n')
}

/**
 * Gives every test of the enclosing suite a repository of its own.
 *
 * @returns The repository of the running test
 */
export function useRepository(): () => Repository {
  const dir = useTempDir({ prefix: 'hf-change-requests-' })
  let current: Repository | null = null
  const listening: Server[] = []
  const connected: Socket[] = []

  beforeEach(() => {
    const root = dir.mkdir('work')
    const bare = dir.mkdir('remote.git')
    const run = (cwd: string, args: readonly string[]): string =>
      execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    jest.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    jest.stubEnv('GIT_CONFIG_GLOBAL', dir.write('global.gitconfig', ''))
    for (const name of MACHINE_VARIABLES) jest.stubEnv(name, undefined)
    const script = dir.write('ssh.mjs', sshScript(bare)).split(sep).join(posix.sep)
    run(bare, ['init', '-q', '--bare', '-b', 'main'])
    run(root, ['init', '-q', '-b', 'main'])
    for (const [key, value] of [
      ['user.name', 'Spec'],
      ['user.email', 'spec@example.com'],
      ['commit.gpgsign', 'false'],
      ['core.sshCommand', `node "${script}"`],
      ['ssh.variant', 'simple'],
      ['credential.helper', HELPERS.token],
    ]) {
      run(root, ['config', key as string, value as string])
    }
    run(root, ['remote', 'add', 'origin', REMOTE_URL])
    dir.write('work/.git/info/exclude', 'hooks.config.ts\n')
    let count = 0
    const commit = (subject: string, body?: string): string => {
      count += 1
      dir.write(`work/change-${count}.txt`, `${count}\n`)
      run(root, ['add', '-A'])
      run(root, ['commit', '-q', '-m', subject, ...(body === undefined ? [] : ['-m', body])])
      return run(root, ['rev-parse', 'HEAD'])
    }
    commit('chore: start')
    run(root, ['push', '-q', '-u', 'origin', 'main'])
    run(root, ['remote', 'set-head', 'origin', 'main'])
    run(root, ['checkout', '-q', '-b', 'feature'])
    commit('feat: add a page', 'The page lists the runs.\n\nIt reads them once.')
    current = {
      root,
      bare,
      git: (args) => run(root, args),
      commit,
      helper: (answer) => void run(root, ['config', 'credential.helper', HELPERS[answer]]),
      hang: async () => {
        let started: () => void = () => undefined
        let ended: () => void = () => undefined
        const hung: HungHelper = {
          started: createPromise<void>((resolve) => (started = resolve)),
          ended: createPromise<void>((resolve) => (ended = resolve)),
        }
        const server = createServer((socket) => {
          connected.push(socket)
          socket.on('error', () => undefined).on('close', () => ended())
          started()
        })
        listening.push(server)
        await createPromise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
        const script = dir
          .write('hang.mjs', hangScript((server.address() as AddressInfo).port))
          .split(sep)
          .join(posix.sep)
        run(root, ['config', 'credential.helper', `!f() { node "${script}"; }; f`])
        return hung
      },
      configure: (config) => void dir.write('work/hooks.config.ts', `export default ${stringify(config)}\n`),
    }
  })

  afterEach(async () => {
    jest.restoreAllMocks()
    current = null
    // how: a helper still connected ends once its connection closes
    for (const socket of connected.splice(0)) socket.destroy()
    await promiseAll(listening.splice(0).map((server) => createPromise<void>((resolve) => server.close(() => resolve()))))
  })

  return () => {
    if (current === null) throw createError('a repository exists only inside a test')
    return current
  }
}
