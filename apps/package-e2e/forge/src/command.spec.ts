/**
 * E2E tests for the `forge` command of `@hyperfrontend/forge`.
 *
 * The packed tarball is installed into a consumer outside the workspace, with the published linter beside it and no code of
 * the consumer's own: a settings file and the environment are all it has. The short commands run as npm links them into the
 * consumer, through the shim on Windows; the instance runs as a supervisor would start it, the installed file under Node.
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { StartedForge } from './support/forge-process'
import type { GitClient } from './support/git-client'
import type { Api } from './support/stand-ins'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'
import { cleanSignalExit, sendSignal, shimCommand } from '@hyperfrontend/testing/process'
import { discardAll, ended, lines, startForge } from './support/forge-process'
import { gitClient, killGitCalls } from './support/git-client'
import { ownerApi } from './support/stand-ins'

/** How a run of the command ended. */
interface CommandRun {
  /** Its exit code. */
  readonly code: number | null
  /** Its standard output. */
  readonly stdout: string
  /** Its standard error. */
  readonly stderr: string
}

const SETTINGS = {
  schema: 1,
  site: { name: 'Orchard Code' },
  tenant: 'orchard',
  owners: [{ issuer: 'http://127.0.0.1:1', subject: 'orchard-owner' }],
  namespaces: ['orchard'],
  signIn: [{ name: 'first', label: 'First', issuer: 'http://127.0.0.1:1', clientId: 'orchard', scopes: ['openid'] }],
  outbound: [],
  credentials: [],
  hookSecrets: [],
}

// note: A README only a Markdown parser turns into a heading and a strong word.
const README = '# The presses\n\nKept **here**.\n'

// note: A secret written where the settings name variables, which no output may repeat.
const MISPLACED_SECRET = 'orchard-misplaced-secret-0001'

// note: The deadlines of polls: a backup that waits on the boot's own, and the boot's pass over a restored directory.
const BACKUP_MS = 120000
const PREPARED_MS = 60000

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL, peers: ['@hyperfrontend/linter@0.4.0'] })

describe('the forge command', () => {
  let git: GitClient
  let forge: StartedForge

  const at = (name: string): string => join(consumer.path, 'e2e', name)
  const environment = (dataDir: string, more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
    FORGE_DATA_DIR: dataDir,
    FORGE_SESSION_KEYS: `k1:${randomBytes(32).toString('base64url')}`,
    ...more,
  })
  const command = (args: readonly string[], variables: NodeJS.ProcessEnv = {}): CommandRun => {
    const npx = shimCommand('npx', ['--no-install', 'forge', ...args])
    const run = spawnSync(npx.file, [...npx.args], {
      cwd: consumer.path,
      env: { ...process.env, ...variables },
      shell: npx.shell,
      encoding: 'utf8',
      timeout: BACKUP_MS,
      windowsHide: true,
    })
    return { code: run.status, stdout: run.stdout, stderr: run.stderr }
  }
  const serve = (dataDir: string, more: NodeJS.ProcessEnv = {}): Promise<StartedForge> =>
    startForge(
      join(consumer.path, 'node_modules', '@hyperfrontend', 'forge', 'bin', 'forge.mjs'),
      consumer.path,
      environment(dataDir, more),
      ['serve', '--settings', 'forge.json']
    )
  const page = async (path: string): Promise<string> => (await fetch(`${forge.origin}${path}`)).text()

  before(() => {
    for (const name of ['data', 'backups', 'home']) mkdirSync(at(name), { recursive: true })
    git = gitClient(at('home'))
    consumer.write('forge.json', JSON.stringify(SETTINGS, null, 2))
  })

  after(async () => {
    killGitCalls()
    await discardAll()
  })

  describe('a command line and a settings file it refuses', () => {
    it('answers 0 and the usage when asked for help', () => {
      expect(command(['--help'])).toMatchObject({ code: 0, stdout: expect.stringContaining('usage: forge serve') })
    })

    it('answers 64 to a command it does not have', () => {
      expect(command(['start']).code).toBe(64)
    })

    it('answers 78 with the problems of the settings and none of their values', () => {
      const credentials = [{ name: 'peer', variable: 'PEER', secret: MISPLACED_SECRET }]
      consumer.write('refused.json', JSON.stringify({ ...SETTINGS, namespaces: ['healthz'], credentials }))
      const refused = command(['serve', '--settings', 'refused.json'])
      expect({
        code: refused.code,
        problems: lines(refused.stderr).filter((line) => line.startsWith('  - ')).length,
        repeated: `${refused.stdout}${refused.stderr}`.includes(MISPLACED_SECRET),
      }).toEqual({ code: 78, problems: 5, repeated: false })
    })
  })

  describe('an instance on a settings file', () => {
    let token: CommandRun
    let api: Api
    let shown: string

    before(async () => {
      forge = await serve(at('data'), { FORGE_BACKUP_DIR: at('backups') })
      token = command(
        ['token', '--settings', 'forge.json', '--scopes', 'git:read,git:write,admin', '--days', '1', '--name', 'command e2e'],
        environment(at('data'))
      )
      api = ownerApi(forge.origin, token.stdout.trim())
      await api('PUT', '/repositories/orchard/presses', { visibility: 'public', defaultBranch: 'main' })
      const work = at('work')
      await git.ok(['init', '--quiet', '--initial-branch=main', work])
      writeFileSync(join(work, 'README.md'), README)
      await git.ok(['add', 'README.md'], { cwd: work })
      await git.ok(['commit', '--quiet', '--message', 'Add the presses'], { cwd: work })
      await git.ok(['push', '--quiet', `${forge.origin}/orchard/presses.git`, 'main'], { cwd: work, token: token.stdout.trim() })
      shown = await page('/orchard/presses')
    })

    it('prints a token and nothing else', () => {
      expect(token).toMatchObject({ code: 0, stdout: expect.stringMatching(/^forge_\S+\r?\n$/) })
    })

    it('says on standard error whose the token is', () => {
      expect(token.stderr).toContain('Issued to the owner orchard-owner at http://127.0.0.1:1.')
    })

    it('takes the token for the owner’s', async () => {
      expect((await api('GET', '/status')).status).toBe(200)
    })

    it('renders a README with the parser of the linter installed beside it', () => {
      expect(shown).toContain('<h1>The presses</h1><p>Kept <strong>here</strong>.</p>')
    })

    it('says nothing of READMEs shown as text', () => {
      expect(forge.service.stdout()).not.toContain('READMEs are shown as text')
    })
  })

  describe('a backup restored and run where no linter is installed', () => {
    let exit: ChildExit
    let restored: CommandRun
    let shown: string

    before(async () => {
      // why: the boot's own backup may have begun before the push, so the one to restore is asked for after it
      const token = command(
        ['token', '--settings', 'forge.json', '--scopes', 'admin', '--days', '1', '--name', 'backup'],
        environment(at('data'))
      )
      const api = ownerApi(forge.origin, token.stdout.trim())
      const asked = await waitUntil(
        async () => {
          const answer = await api('POST', '/backups')
          return answer.status === 409 ? undefined : answer
        },
        { timeout: BACKUP_MS, interval: 1000 }
      )
      const complete = async (): Promise<boolean> =>
        (((await api('GET', '/backups')).body?.['sets'] ?? []) as { set: string; complete: boolean }[]).some(
          (entry) => entry.set === asked.body?.['set'] && entry.complete
        )
      await waitUntil(complete, { timeout: BACKUP_MS, interval: 100 })
      sendSignal(forge.service.child, 'SIGTERM')
      exit = await ended(forge.service)

      restored = command(['restore', '--settings', 'forge.json', '--from', 'e2e/backups', '--to', 'e2e/restored'])
      rmSync(join(consumer.path, 'node_modules', '@hyperfrontend', 'linter'), { recursive: true, force: true })
      forge = await serve(at('restored'), { FORGE_OUTBOUND: 'off' })
      // why: an instance answers 503 for a repository until its boot's pass has reached it
      await waitUntil(async () => (await fetch(`${forge.origin}/orchard/presses`)).status === 200, { timeout: PREPARED_MS, interval: 100 })
      shown = await page('/orchard/presses')
    })

    it('stops cleanly on the signal', () => {
      expect(exit).toEqual(cleanSignalExit('SIGTERM'))
    })

    it('prints what it restored as JSON', () => {
      expect({ code: restored.code, summary: JSON.parse(restored.stdout) }).toEqual({
        code: 0,
        summary: {
          set: expect.stringMatching(/^\d{17}$/),
          repositories: [{ path: 'orchard/presses', refs: 1, heads: 'match' }],
          database: 'restored',
        },
      })
    })

    it('says that READMEs are shown as text', () => {
      expect(lines(forge.service.stdout())[0]).toMatch(/^READMEs are shown as text: /)
    })

    it('shows the README as it was written', () => {
      expect(shown).toContain('Kept **here**.')
    })

    it('answers 78 when it is told of a linter that is not there', () => {
      expect(command(['serve', '--settings', 'forge.json', '--linter', '.'], environment(at('restored'))).code).toBe(78)
    })
  })
})
