/**
 * Change-request E2E tests for `@hyperfrontend/workspace`.
 *
 * The packed tarball is installed into a consumer whose `hooks.config.ts` holds the settings of the change requests
 * beside its hooks. The installed command line answers the usage of `hf push` and `hf watch`, loads those settings
 * when a hook runs, and prints a run once from a run-state service that a stand-in on loopback plays, for a commit
 * of the consumer's own repository named by its short id.
 */

import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { ConsumerRun } from '@hyperfrontend/testing/consumer'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'

/** The commit the run's header names. */
const COMMIT = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'

/** The run the stand-in lists for the commit. */
const RUN = {
  ref: { host: 'github', run: '7', attempt: 1 },
  header: {
    schema: 1,
    commit: COMMIT,
    ref: 'refs/heads/main',
    trigger: 'push',
    change: null,
    merges: null,
    actor: 'consumer',
    title: 'feat: add a page',
    url: 'https://ci.example.com/runs/7',
    sequence: null,
    startedAt: 1_000,
  },
  kind: 'main',
  status: 'ended',
  outcome: 'success',
  planned: { mode: 'affected', main: true, legs: ['linux'], chains: 1, tasks: 2 },
  tasksEnded: 2,
  endedAt: 61_000,
  runReceivedAt: 1_000,
  attempts: [],
}

/** The attempt of that run: one leg that succeeded, with one task skipped. */
const ATTEMPT = {
  schema: 1,
  ref: RUN.ref,
  header: RUN.header,
  kind: 'main',
  status: 'ended',
  outcome: 'success',
  planned: RUN.planned,
  legs: [
    {
      schema: 1,
      leg: 'linux',
      state: 'ended',
      startedAt: 1_000,
      endedAt: 61_000,
      complete: true,
      node: 'v24.24.0',
      tested: null,
      outcome: 'success',
      carriedFrom: null,
      conflict: false,
    },
  ],
  tasks: {
    linux: [
      {
        id: 'core:test',
        state: 'ended',
        outcome: 'success',
        exitCode: 0,
        detail: null,
        startedAt: 1_000,
        endedAt: 31_000,
        inherited: null,
        conflict: false,
      },
      {
        id: 'core:build',
        state: 'ended',
        outcome: 'skipped',
        exitCode: null,
        detail: 'nothing changed',
        startedAt: null,
        endedAt: null,
        inherited: null,
        conflict: false,
      },
    ],
  },
  phases: [],
  end: { schema: 1, outcome: 'success', legs: { linux: 'success' } },
  conflict: false,
  runReceivedAt: 1_000,
  receivedAt: 1_000,
  updatedAt: 61_000,
}

/** What the installed command line answered. */
interface Ran {
  /** The exit code. */
  readonly status: number | null
  /** What it wrote to standard output. */
  readonly stdout: string
}

const consumer = usePackedConsumer({ tarball: process.env['HF_E2E_TARBALL'] })
const received: string[] = []
// note: The consumer's own commit, whose runs the stand-in lists: set once the consumer's repository is made.
let commit = ''
const standIn: Server = createServer((request, response) => {
  received.push(request.url as string)
  const body =
    request.url === `/v1/acme/runs?commit=${commit}`
      ? { schema: 1, runs: [RUN], next: null }
      : request.url === '/v1/acme/runs/github/7/attempts/1'
        ? ATTEMPT
        : null
  response.writeHead(body === null ? 404 : 200, { 'content-type': 'application/json' }).end(JSON.stringify(body ?? { schema: 1 }))
})

/**
 * Locates the installed executable.
 *
 * @returns The path of `hf.mjs` in the consumer's `node_modules`.
 */
const HF = (): string => join(consumer.path, 'node_modules', '@hyperfrontend', 'workspace', 'bin', 'hf.mjs')

/**
 * Runs the installed executable in the consumer, as a clone would: outside CI.
 *
 * @param args - The arguments after `hf`
 * @returns What the run reported
 */
function hf(args: readonly string[]): ConsumerRun {
  return consumer.node([HF(), ...args], { env: { CI: '' } })
}

/**
 * Runs the installed executable without blocking this process, so the stand-in can answer it.
 *
 * @param args - The arguments after `hf`
 * @returns How it ended and what it printed
 */
function hfAside(args: readonly string[]): Promise<Ran> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [HF(), ...args], { cwd: consumer.path, env: { ...process.env, CI: '' }, windowsHide: true })
    let stdout = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
    child.on('close', (status) => resolve({ status, stdout }))
  })
}

/**
 * Makes the consumer a Git repository of one commit, isolated from the machine's Git configuration.
 *
 * @returns The commit's whole id
 */
function committed(): string {
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: consumer.write('global.gitconfig', '') }
  const git = (args: readonly string[]): string => execFileSync('git', args, { cwd: consumer.path, env, encoding: 'utf8' }).trim()
  git(['init', '-q'])
  git(['-c', 'user.name=Consumer', '-c', 'user.email=consumer@example.com', 'commit', '-q', '--allow-empty', '-m', 'feat: add a page'])
  return git(['rev-parse', 'HEAD'])
}

before(async () => {
  commit = committed()
  await new Promise<void>((resolve) => standIn.listen(0, '127.0.0.1', () => resolve()))
  const origin = `http://127.0.0.1:${(standIn.address() as AddressInfo).port}`
  consumer.writeTree({
    'hf.json': {},
    'hooks.config.ts': [
      "import { defineHooks } from '@hyperfrontend/workspace/git-hooks'",
      '',
      'export default defineHooks({',
      "  'pre-commit': [{ name: 'check', run: ['node', '-e', 'process.exit(0)'] }],",
      '  changeRequests: {',
      '    open: true,',
      "    hosts: { 'code.example.com': { kind: 'forgejo' } },",
      `    runState: { origin: '${origin}', tenant: 'acme', host: 'github' },`,
      '  },',
      '})',
      '',
    ].join('\n'),
  })
})

after(async () => {
  await new Promise<void>((resolve) => {
    standIn.close(() => resolve())
    standIn.closeAllConnections()
  })
})

describe('hf push', () => {
  it('answers --help with its usage and runs nothing', () => {
    const run = hf(['push', '--help'])
    expect({ status: run.status, stdout: run.stdout }).toEqual({
      status: 0,
      stdout:
        'usage: hf push [--change-request | --no-change-request] [--base=<branch>] [--title=<text>] [--body-file=<path>] [arguments of git push ...]\n',
    })
  })
})

describe('hf watch', () => {
  it('answers --help with its usage and runs nothing', () => {
    const run = hf(['watch', '--help'])
    expect({ status: run.status, stdout: run.stdout }).toEqual({
      status: 0,
      stdout: 'usage: hf watch [--branch=<branch>] [--commit=<sha>] [--once]\n',
    })
  })

  it('prints the run of a commit named by its short id once, from the run-state service the settings name, and exits as it ended', async () => {
    expect(await hfAside(['watch', '--once', `--commit=${commit.slice(0, 7)}`])).toEqual({
      status: 0,
      stdout: [
        'run https://ci.example.com/runs/7 (main, attempt 1)',
        '1 chains, 2 tasks on linux',
        'linux started',
        'linux core:build skipped: nothing changed',
        'linux success in 1m 0s',
        'success: 1 succeeded, 0 failed, 1 skipped, 0 cancelled',
        'https://ci.example.com/runs/7',
        '',
      ].join('\n'),
    })
  })
})

describe('hooks.config.ts with the settings of the change requests', () => {
  it('loads beside the hooks, so a hook runs', () => {
    const run = hf(['hooks', 'run', 'pre-commit'])
    expect({ status: run.status, listed: /✓ check/.test(run.stderr) }).toEqual({ status: 0, listed: true })
  })

  it('is refused with the setting that is wrong', () => {
    consumer.write('bad/hf.json', '{}')
    consumer.write('bad/hooks.config.ts', "export default { changeRequests: { open: 'yes' } }\n")
    const run = consumer.node([HF(), 'hooks', 'run', 'pre-commit'], { cwd: 'bad', env: { CI: '' } })
    expect({ status: run.status, said: run.stderr.includes('changeRequests.open is true or false') }).toEqual({ status: 1, said: true })
  })
})
