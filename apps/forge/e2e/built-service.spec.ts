/**
 * The built service, end to end: built from its own sources by the service executor, sealed with settings whose sign-in provider and
 * outbound origin are on the loopback interface, started as the platform starts it under plain Node.js, and used as its users would: the
 * Git on the `PATH`, the owner's API, a browser's pages, a Git host to mirror to, a log store that takes its lines, a restart on the same
 * data, and a backup restored by the restore command into a second instance. Every step is a suite whose hook acts and whose tests each
 * hold one thing that was seen.
 *
 * @module service-forge/e2e
 */

import type { ForgeSettings } from '@hyperfrontend/forge/service'
import type { ChildExit } from '@hyperfrontend/testing/process'
import type { GitCall, GitClient, GitOutcome } from '../src/__test-utils__/git-client'
import type { ApiAnswer, OwnerApi } from '../src/__test-utils__/owner-api'
import type { BuiltService } from './__test-utils__/build'
import type { GitRemote } from './__test-utils__/git-remote'
import type { LogStore } from './__test-utils__/log-store'
import type { StartedInstance, SuiteProcess } from './__test-utils__/process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { fileURLToPath } from 'node:url'
import { issueOwnerToken } from '@hyperfrontend/forge/service'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import { gitClient, killGitCalls } from '../src/__test-utils__/git-client'
import { ownerApi } from '../src/__test-utils__/owner-api'
import { SPEC_SETTINGS, SPEC_VARIABLES } from '../src/__test-utils__/settings'
import { buildWithSettings } from './__test-utils__/build'
import { gitRemote } from './__test-utils__/git-remote'
import { logStore } from './__test-utils__/log-store'
import { discardAll, ended, startInstance, startNode } from './__test-utils__/process'

/** The workspace root: the build reads the service's sources and the toolchain from it, and the commands run from it. */
const ROOT = fileURLToPath(createURL('../../../', import.meta.url))

// note: The secrets of the suite, each a stand-in: the password of the Git host a mirror pushes to, and the instance's key at the log store.
const REMOTE_PASSWORD = 'standin-remote-password'
const LOGS_KEY = 'standin-writer-key-of-the-log-store-01'

// note: The sizes the steps name: a file whose push is sent chunked, the bound on one object, and an object one byte over it.
const CHUNKED_BYTES = 3 * 1024 * 1024
const OBJECT_BYTES = 4 * 1024 * 1024
const OVERSIZED_BYTES = OBJECT_BYTES + 1

/** The most Markdown Forge renders. */
const MOST_MARKDOWN = 65536

// note: 60s bounds each wait on work the instance does by itself: a mirror's push, a backup, the boot's pass over what it holds, a README.
const WORK_MS = 60000

/** The line above a README the renderer gave up on. */
const GAVE_UP = 'This README could not be rendered, so it is shown as text.'

/** The READMEs of the pages step, by directory: one as people write them, one nested deeper than Forge renders, and one the parser is slow on. */
const READMES = {
  plain: '# Orchard\n\nKeeps the code of its presses.\n',
  nested: `${'> '.repeat(80)}too deep\n`,
  slow: `[x]: /y\n\n${'[x] '.repeat(MOST_MARKDOWN)}`.slice(0, MOST_MARKDOWN),
}

describe('the built service-forge, sealed with stand-ins', () => {
  let work: ReturnType<typeof createTempDir> | undefined
  let remote: GitRemote | undefined
  let logs: LogStore | undefined
  let built: BuiltService
  let forge: StartedInstance
  let git: GitClient
  let api: OwnerApi
  let owner: GitCall
  let settings: ForgeSettings
  let token: string

  const at = (name: string): string => (work as ReturnType<typeof createTempDir>).resolve(name)
  const urlOf = (repository: string): string => `${forge.origin}/${repository}.git`
  const page = async (path: string): Promise<string> => (await fetch(`${forge.origin}${path}`)).text()
  const refsIn = (directory: string): Promise<string> => git.ok(['for-each-ref', '--format=%(refname) %(objectname)'], { cwd: directory })
  const objectsIn = (directory: string): Promise<string> => git.ok(['cat-file', '--batch-all-objects', '--batch-check'], { cwd: directory })
  // how: the refs a remote advertises, written as `for-each-ref` writes a repository's own, without `HEAD` and the peeled tags
  const refsAt = async (repository: string): Promise<string> =>
    (await git.ok(['ls-remote', urlOf(repository)], owner))
      .split(/\r?\n/)
      .filter((line) => line.includes('\trefs/') && !line.endsWith('^{}'))
      .map((line) => line.split('\t').reverse().join(' '))
      .join('\n')
  // why: an instance starts before its boot's pass has prepared what it holds, and answers 503 for a repository the pass has not reached
  const prepared = (repository: string): Promise<string> =>
    waitUntil(() => refsAt(repository).catch(() => undefined), { timeout: WORK_MS, interval: 100 })
  const commit = async (directory: string, file: string, content: string | Uint8Array): Promise<void> => {
    writeFileSync(join(directory, file), content)
    await git.ok(['add', file], { cwd: directory })
    await git.ok(['commit', '--quiet', '--message', `Add ${file}`], { cwd: directory })
  }
  const environment = (dataDir: string): Record<string, string> => ({
    ...SPEC_VARIABLES,
    FORGE_DATA_DIR: dataDir,
    FORGE_MAX_OBJECT_BYTES: String(OBJECT_BYTES),
    FORGE_SPEC_REMOTE_PASSWORD: REMOTE_PASSWORD,
  })
  const live = (): Record<string, string> => ({
    ...environment(at('data')),
    FORGE_BACKUP_DIR: at('backups'),
    LOGS_ORIGIN: logs?.origin ?? '',
    LOGS_KEY,
  })
  const command = async (name: string, ...args: string[]): Promise<SuiteProcess> => {
    const hooks = './libs/workspace/src/hooks/index.ts'
    const child = startNode(['--import', hooks, join('apps', 'forge', 'src', 'bin', `${name}.ts`), ...args], ROOT)
    await ended(child)
    return child
  }

  before(async () => {
    mkdirSync(join(ROOT, 'tmp'), { recursive: true })
    const directory = createTempDir({ parent: join(ROOT, 'tmp'), prefix: 'forge-e2e-' })
    work = directory
    for (const name of ['data', 'backups', 'home', 'remote']) directory.mkdir(name)
    git = gitClient(at('home'))
    await git.ok(['init', '--quiet', '--bare', '--initial-branch=main', join(at('remote'), 'mirror.git')])
    remote = await gitRemote(at('remote'), `Basic ${Buffer.from(`mirror:${REMOTE_PASSWORD}`).toString('base64')}`)
    logs = await logStore()
    settings = {
      ...SPEC_SETTINGS,
      outbound: [remote.origin],
      credentials: [{ name: 'standin', variable: 'FORGE_SPEC_REMOTE_PASSWORD', origin: remote.origin, username: 'mirror' }],
    }
    built = await buildWithSettings(ROOT, directory.path, settings)
    forge = await startInstance(built.directory, live())
    token = await issueOwnerToken({
      dataDir: at('data'),
      settings,
      scopes: ['git:read', 'git:write', 'admin'],
      days: 1,
      name: 'service e2e',
    })
    owner = { token }
    api = ownerApi(forge.origin, token)
  })

  after(async () => {
    killGitCalls()
    await discardAll()
    await remote?.close()
    await logs?.close()
    work?.remove()
  })

  describe('started', () => {
    it('boots on the release its build wrote', () => {
      expect(forge.release).toBe(built.release)
    })

    it('is ready', async () => {
      expect((await fetch(`${forge.origin}/readyz`)).status).toBe(200)
    })

    it('shows the name its settings give', async () => {
      expect(await page('/')).toContain('Spec Forge')
    })

    it('keeps crawlers out of every address that answers bytes', async () => {
      expect(await page('/robots.txt')).toContain('Disallow: /*/*/raw/')
    })

    // why: the process is asked and not a file it wrote, since a directory with an access list of its own decides a new file's mode whatever the umask
    it('runs under a umask that keeps what it writes for its own user', () => {
      expect(readFileSync(`/proc/${forge.service.child.pid}/status`, 'utf8')).toMatch(/^Umask:\t0077$/m)
    })

    it('ships its started line to the log store', async () => {
      const line = await waitUntil(() => logs?.lines.find((text) => text.startsWith('started port=')), { timeout: WORK_MS, interval: 20 })
      expect(line).toBe(`started port=${createURL(forge.origin).port} release=${built.release}`)
    })

    it('presents its own key at the log store, at the one address', () => {
      expect([...createSet(logs?.calls)]).toEqual([`POST /v1/lines ${LOGS_KEY}`])
    })
  })

  describe('a history pushed, cloned and fetched with Git', () => {
    let created: number[]
    let cloned: { refs: string; objects: string; fsck: number | null }
    let pushed: { refs: string; objects: string }
    let fetched: { refs: string; expected: string }
    let oversized: { push: GitOutcome; before: string; after: string }

    before(async () => {
      const made = [
        await api('PUT', '/repositories/spec/private', { visibility: 'private', defaultBranch: 'main' }),
        await api('PUT', '/repositories/spec/public', { visibility: 'public', defaultBranch: 'main' }),
      ]
      created = made.map(({ status }) => status)
      const source = at('source')
      await git.ok(['init', '--quiet', '--initial-branch=main', source])
      await commit(source, 'README.md', READMES.plain)
      await commit(source, 'press.bin', randomBytes(CHUNKED_BYTES))
      await commit(source, 'page.html', '<script>alert(1)</script>\n')
      await git.ok(['tag', '--annotate', 'v1', '--message', 'The first press'], { cwd: source })
      for (const repository of ['spec/private', 'spec/public'])
        await git.ok(['push', urlOf(repository), 'main', 'v1'], { ...owner, cwd: source })
      pushed = { refs: await refsIn(source), objects: await objectsIn(source) }

      const mirror = at('clone-mirror')
      await git.ok(['clone', '--quiet', '--mirror', urlOf('spec/private'), mirror], owner)
      const { code } = await git.run(['fsck', '--strict'], { cwd: mirror })
      cloned = { refs: await refsIn(mirror), objects: await objectsIn(mirror), fsck: code }

      await commit(source, 'second.txt', 'A second push.\n')
      for (const repository of ['spec/private', 'spec/public']) await git.ok(['push', urlOf(repository), 'main'], { ...owner, cwd: source })
      await git.ok(['fetch', '--quiet', 'origin'], { ...owner, cwd: mirror })
      fetched = { refs: await refsIn(mirror), expected: await refsIn(source) }

      const held = await refsAt('spec/public')
      const large = at('clone-large')
      await git.ok(['clone', '--quiet', '--depth', '1', urlOf('spec/public'), large], owner)
      await commit(large, 'oversized.bin', Buffer.alloc(OVERSIZED_BYTES))
      const push = await git.run(['push', 'origin', 'main'], { ...owner, cwd: large })
      oversized = { push, before: held, after: await refsAt('spec/public') }
    })

    it('takes both repositories from the owner’s API', () => {
      expect(created).toEqual([201, 201])
    })

    it('clones the refs that were pushed', () => {
      expect(cloned.refs).toBe(pushed.refs)
    })

    it('clones the objects that were pushed', () => {
      expect(cloned.objects).toBe(pushed.objects)
    })

    it('clones a repository `fsck` finds nothing wrong with', () => {
      expect(cloned.fsck).toBe(0)
    })

    it('fetches the refs of a second push', () => {
      expect(fetched.refs).toBe(fetched.expected)
    })

    it('tells the client of a push whose object is over the bound so', () => {
      expect(oversized.push.stderr).toContain('error: remote unpack failed: object too large')
    })

    it('leaves the refs as they were after the refused push', () => {
      expect(oversized.after).toBe(oversized.before)
    })
  })

  describe('without a token', () => {
    it('refuses a clone of the private repository', async () => {
      expect((await git.run(['clone', '--quiet', urlOf('spec/private'), at('anonymous-private')])).code).toBe(128)
    })

    it('serves a clone of the public one', async () => {
      expect((await git.run(['clone', '--quiet', urlOf('spec/public'), at('anonymous-public')])).code).toBe(0)
    })

    it('refuses a push to the public one', async () => {
      expect((await git.run(['push', urlOf('spec/public'), 'main:unasked'], { cwd: at('source') })).code).not.toBe(0)
    })

    it('answers 403 to a request for the refs that a browser’s page sent', async () => {
      const answer = await fetch(`${forge.origin}/spec/public.git/info/refs?service=git-upload-pack`, {
        headers: { origin: 'https://elsewhere.example' },
      })
      expect(answer.status).toBe(403)
    })
  })

  describe('its pages', () => {
    const statuses: number[] = []
    let slow: string

    before(async () => {
      const source = at('source')
      for (const name of ['nested', 'slow'] as const) {
        mkdirSync(join(source, name))
        await commit(source, join(name, 'README.md'), READMES[name])
      }
      await git.ok(['push', urlOf('spec/public'), 'main'], { ...owner, cwd: source })
      let working = true
      const shown = page('/spec/public/tree/main/slow').finally(() => (working = false))
      while (working) statuses.push((await fetch(`${forge.origin}/readyz`)).status)
      slow = await shown
    })

    it('show a README’s first heading as one: the worker runs the built main, with the linter’s parser in it', async () => {
      const shown = await waitUntil(async () => ((text) => (text.includes('is busy') ? undefined : text))(await page('/spec/public')), {
        timeout: WORK_MS,
        interval: 100,
      })
      expect(shown).toContain('<h1>Orchard</h1>')
    })

    it('show a README past what is rendered as text, and say so', async () => {
      expect(await page('/spec/public/tree/main/nested')).toContain(`<p class="note">${GAVE_UP}</p><pre>&gt; &gt; `)
    })

    it('show a README the parser is slow on', () => {
      expect(slow).toContain('<section class="panel readme">')
    })

    it('leave the probe answering all the while the parser is at work', () => {
      expect([...createSet(statuses)]).toEqual([200])
    })

    it('give a page of a repository as plain text', async () => {
      const answer = await fetch(`${forge.origin}/spec/public/raw/main/page.html`)
      expect(answer.headers.get('content-type')).toBe('text/plain; charset=utf-8')
    })

    it('give it in a sandbox', async () => {
      const answer = await fetch(`${forge.origin}/spec/public/raw/main/page.html`)
      expect(answer.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox")
    })
  })

  describe('a push mirror', () => {
    let mirrored: { remote: string; forge: string }
    let diverged: { refs: string[]; kept: string; main: string }

    before(async () => {
      const source = at('source')
      const directory = join(at('remote'), 'mirror.git')
      await api('PUT', '/repositories/spec/private/mirror', {
        direction: 'push',
        url: `${remote?.origin}/mirror.git`,
        credential: 'standin',
      })
      await git.ok(['push', urlOf('spec/private'), 'main'], { ...owner, cwd: source })
      const refs = await refsAt('spec/private')
      await waitUntil(async () => (await refsIn(directory)) === refs, { timeout: WORK_MS, interval: 100 }).catch(() => undefined)
      mirrored = { remote: await refsIn(directory), forge: refs }

      // how: the remote's `main` moves to a commit Forge never had, so the next push cannot fast-forward it
      const kept = await git.ok(['commit-tree', 'main^{tree}', '-p', 'main', '-m', 'A commit only the remote has'], { cwd: directory })
      await git.ok(['update-ref', 'refs/heads/main', kept], { cwd: directory })
      await commit(source, 'after.txt', 'A push the remote cannot take.\n')
      await git.ok(['push', urlOf('spec/private'), 'main'], { ...owner, cwd: source })
      const seen = async (): Promise<string[]> => {
        const state = (await api('GET', '/repositories/spec/private/mirror')).body?.['state'] as Record<string, object> | undefined
        return keys(state?.['diverged'] ?? {})
      }
      await waitUntil(async () => (await seen()).length > 0, { timeout: WORK_MS, interval: 100 }).catch(() => undefined)
      diverged = { refs: await seen(), kept, main: await git.ok(['rev-parse', 'main'], { cwd: directory }) }
    })

    it('passes a push on to the remote', () => {
      expect(mirrored.remote).toBe(mirrored.forge)
    })

    it('reports a branch the remote moved by itself', () => {
      expect(diverged.refs).toEqual(['refs/heads/main'])
    })

    it('leaves the remote its own commit', () => {
      expect(diverged.main).toBe(diverged.kept)
    })
  })

  describe('a stop and a start on the same data', () => {
    let exit: ChildExit
    let first: string
    let second: string

    before(async () => {
      first = await refsAt('spec/private')
      sendSignal(forge.service.child, 'SIGTERM')
      exit = await ended(forge.service)
      forge = await startInstance(built.directory, live())
      api = ownerApi(forge.origin, token)
      second = await prepared('spec/private')
    })

    it('stops cleanly on the platform’s signal', () => {
      expect(exit).toEqual(cleanSignalExit('SIGTERM'))
    })

    it('ships its last line before it ends', () => {
      expect(logs?.lines).toContain('stopped')
    })

    it('serves the refs it held, to the token it took before', () => {
      expect(second).toBe(first)
    })
  })

  describe('a backup, and the commands that start from one', () => {
    let complete: boolean
    let first: string
    let intoFull: SuiteProcess
    let intoNew: SuiteProcess
    let refused: SuiteProcess
    let restored: string
    let set: string

    before(async () => {
      // why: a first boot starts a backup of its own, and one instance runs one backup at a time
      const asked = await waitUntil(
        async () => ((answer: ApiAnswer) => (answer.status === 409 ? undefined : answer))(await api('POST', '/backups')),
        { timeout: WORK_MS, interval: 100 }
      )
      set = String(asked.body?.['set'])
      const held = async (): Promise<boolean> =>
        (((await api('GET', '/backups')).body?.['sets'] ?? []) as Record<string, unknown>[]).some(
          (entry) => entry['set'] === set && entry['complete'] === true
        )
      complete = await waitUntil(held, { timeout: WORK_MS, interval: 100 }).catch(() => false)
      first = await refsAt('spec/private')
      sendSignal(forge.service.child, 'SIGTERM')
      await ended(forge.service)

      intoFull = await command('restore', `--from=${at('backups')}`, `--to=${at('source')}`)
      intoNew = await command('restore', `--from=${at('backups')}`, `--to=${at('restored')}`, `--set=${set}`)
      refused = await command('token', `--data=${at('home')}`, '--scopes=admin', '--days=1', '--name=e2e')
      forge = await startInstance(built.directory, { ...environment(at('restored')), FORGE_OUTBOUND: 'off' })
      restored = await prepared('spec/private')
    })

    it('completes', () => {
      expect(complete).toBe(true)
    })

    it('restores nothing into a directory that holds files', () => {
      expect({ code: intoFull.exit()?.code, stdout: intoFull.stdout(), stderr: intoFull.stderr() }).toEqual({
        code: 1,
        stdout: '',
        stderr: 'the target holds files; restore into an empty directory\n',
      })
    })

    it('restores the set into a new one, and says what it restored', () => {
      expect(intoNew.stdout().split(/\r?\n/)).toEqual([
        `restored the set ${set} into ${at('restored')}`,
        expect.stringMatching(/^ {2}spec\/private: [1-9][0-9]* refs, as the set recorded them$/),
        expect.stringMatching(/^ {2}spec\/public: [1-9][0-9]* refs, as the set recorded them$/),
        'the database: restored',
        '',
      ])
    })

    it('makes no owner’s token for a directory no instance ran on, and says why in one line', () => {
      expect({ code: refused.exit()?.code, stdout: refused.stdout(), lines: refused.stderr().split(/\r?\n/).length }).toEqual({
        code: 1,
        stdout: '',
        lines: 2,
      })
    })

    it('serves the same refs from what was restored', () => {
      expect(restored).toBe(first)
    })
  })
})
