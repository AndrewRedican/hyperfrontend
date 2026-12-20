/**
 * Service E2E tests for `@hyperfrontend/forge`.
 *
 * The packed tarball is installed into a consumer outside the workspace, and the suite writes a Forge of that consumer's
 * own into it: its settings, its main, its render worker. The Forge runs as a process of its own under plain Node, and the
 * suite uses it as its users would: the Git on the `PATH`, the owner's API over HTTP, a remote of Git's own to mirror with,
 * a receiver for its webhooks, a backup that is restored into a second instance. Every step is a suite whose hook acts and
 * whose tests each hold one thing that was seen.
 */

import type { ChildExit } from '@hyperfrontend/testing/process'
import type { StartedForge } from './support/forge-process'
import type { GitCall, GitClient, GitOutcome } from './support/git-client'
import type { GitRemote } from './support/git-remote'
import type { Api, ApiAnswer, Delivery, Receiver, Relay } from './support/stand-ins'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'
import { cleanSignalExit, sendSignal } from '@hyperfrontend/testing/process'
import { discardAll, ended, startForge } from './support/forge-process'
import { gitClient, killGitCalls } from './support/git-client'
import { gitRemote } from './support/git-remote'
import { ownerApi, receiver, relay } from './support/stand-ins'

/** What a restore in the consumer came back with: its summary, or the sentence it refused with. */
interface Restored {
  /** The refusal's message, or `null` for a restore that ran. */
  readonly refused: string | null
  /** Each repository's path and what the restore said of its refs. */
  readonly repositories: readonly (readonly [string, string])[]
}

// note: The consumer's main: a Forge on the settings beside it, and its own render worker, whose parser reads paragraphs and nothing else.
const FORGE_MAIN = [
  `import { readFileSync } from 'node:fs'`,
  `import { isReadmeWorker, runForge, serveReadmeWorker } from '@hyperfrontend/forge/service'`,
  ``,
  `const paragraphs = (source) => ({`,
  `  kind: 'root',`,
  `  children: source`,
  `    .split(/\\n{2,}/)`,
  `    .map((text) => text.trim())`,
  `    .filter((text) => text !== '')`,
  `    .map((text) => ({ kind: 'paragraph', children: [{ kind: 'text', value: text }] })),`,
  `})`,
  ``,
  `if (isReadmeWorker()) serveReadmeWorker(paragraphs)`,
  `else {`,
  `  const settings = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'))`,
  `  void runForge({ settings, readmeWorker: new URL(import.meta.url) })`,
  `}`,
  ``,
].join('\n')

// note: A second main of the consumer's: it issues an owner's token for the data directory it is given, on the same settings, and prints it.
const TOKEN_MAIN = [
  `import { readFileSync } from 'node:fs'`,
  `import { issueOwnerToken } from '@hyperfrontend/forge/service'`,
  ``,
  `const settings = JSON.parse(readFileSync(new URL('./settings.json', import.meta.url), 'utf8'))`,
  `const scopes = ['git:read', 'git:write', 'admin']`,
  `process.stdout.write(await issueOwnerToken({ dataDir: process.argv[2], settings, scopes, days: 1, name: 'consumer e2e' }))`,
  ``,
].join('\n')

// note: The one paragraph of the README the suite pushes, which the consumer's parser must give back as a `p`.
const README_TEXT = 'Orchard keeps the code of its presses here.'

// note: The secrets the consumer's settings name by variable: the mirror credential's, the hook's and one provider's.
const REMOTE_PASSWORD = 'standin-remote-password'
const HOOK_SECRET = 'orchard-hook-secret-0001'
const PROVIDER_SECRET = 'orchard-first-secret'

// note: The session key both instances boot with; nothing signs in, and the kernel still asks for one.
const SESSION_KEYS = `k1:${randomBytes(32).toString('base64url')}`

// note: The sizes the steps name: a file whose push is sent chunked, an object one byte over the default bound on one object, the file a cut clone is still reading, and the anonymous budget of one repository in an hour.
const CHUNKED_BYTES = 3 * 1024 * 1024
const OVERSIZED_BYTES = 52428801
const SLOW_CLONE_BYTES = 32 * 1024 * 1024
const ANONYMOUS_BYTES_PER_HOUR = 16 * 1024 * 1024

// note: The most bytes the relay passes back in a second, and how many it must have passed before the clone is cut: more than every ref and the pack's first pieces.
const RELAY_BYTES_PER_SECOND = 1024 * 1024
const RELAY_PASSED_BYTES = 256 * 1024

// note: The waits the steps name, as deadlines of polls: a push mirror, a pull mirror, a backup that waits on the boot's own, a transport child that outlives its client, and the boot's pass over a restored directory.
const PUSH_MIRROR_MS = 60000
const PULL_MIRROR_MS = 30000
const BACKUP_MS = 120000
const CHILD_GONE_MS = 5000
const PREPARED_MS = 60000

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL })

describe('@hyperfrontend/forge service', () => {
  let forge: StartedForge
  let git: GitClient
  let remote: GitRemote
  let hooks: Receiver
  let api: Api
  let owner: GitCall
  let source: string
  let slow: Relay | undefined

  const at = (name: string): string => join(consumer.path, 'e2e', name)
  const settings = (): Record<string, unknown> => ({
    schema: 1,
    site: { name: 'Orchard Code' },
    tenant: 'e2e',
    tokenPrefix: 'e2e_',
    owners: [{ issuer: 'http://127.0.0.1:1', subject: 'orchard-owner' }],
    namespaces: ['e2e'],
    signIn: [
      {
        name: 'first',
        label: 'First Orchard',
        issuer: 'http://127.0.0.1:1',
        clientId: 'orchard-first',
        scopes: ['openid'],
        variable: 'FORGE_ORCHARD_FIRST_SECRET',
      },
      { name: 'second', label: 'Second Orchard', issuer: 'http://127.0.0.1:2', clientId: 'orchard-second', scopes: ['openid', 'email'] },
    ],
    outbound: [remote.origin, hooks.origin],
    credentials: [{ name: 'standin', variable: 'FORGE_ORCHARD_REMOTE_PASSWORD', origin: remote.origin, username: 'mirror' }],
    hookSecrets: [{ name: 'e2e', variable: 'FORGE_ORCHARD_HOOK_SECRET' }],
  })
  const environment = (dataDir: string, more: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
    FORGE_DATA_DIR: dataDir,
    FORGE_SESSION_KEYS: SESSION_KEYS,
    FORGE_MIRROR_PULL_EVERY: '10s',
    FORGE_HOOK_RETRY_BASE: '1s',
    FORGE_REQUESTS_PER_MINUTE: '100000',
    FORGE_REPOSITORY_ANONYMOUS_BYTES_PER_HOUR: String(ANONYMOUS_BYTES_PER_HOUR),
    FORGE_ORCHARD_FIRST_SECRET: PROVIDER_SECRET,
    FORGE_ORCHARD_REMOTE_PASSWORD: REMOTE_PASSWORD,
    FORGE_ORCHARD_HOOK_SECRET: HOOK_SECRET,
    ...more,
  })
  const urlOf = (repository: string, origin: string = forge.origin): string => `${origin}/${repository}.git`
  const refsIn = (directory: string): Promise<string> => git.ok(['for-each-ref', '--format=%(refname) %(objectname)'], { cwd: directory })
  const objectsIn = (directory: string): Promise<string> => git.ok(['cat-file', '--batch-all-objects', '--batch-check'], { cwd: directory })
  // how: the refs a remote advertises, written as `for-each-ref` writes a repository's own, without `HEAD` and the peeled tags
  const refsAt = async (url: string, call: GitCall = {}): Promise<string> =>
    (await git.ok(['ls-remote', url], call))
      .split(/\r?\n/)
      .filter((line) => line.includes('\trefs/') && !line.endsWith('^{}'))
      .map((line) => line.split('\t').reverse().join(' '))
      .join('\n')
  const commit = async (directory: string, file: string, content: string | Uint8Array): Promise<void> => {
    writeFileSync(join(directory, file), content)
    await git.ok(['add', file], { cwd: directory })
    await git.ok(['commit', '--quiet', '--message', `Add ${file}`], { cwd: directory })
  }
  const anonymous = (path: string, headers: Record<string, string> = {}): Promise<Response> => fetch(`${forge.origin}${path}`, { headers })

  before(async () => {
    for (const name of ['data', 'backups', 'home', 'remote']) mkdirSync(at(name), { recursive: true })
    git = gitClient(at('home'))
    for (const name of ['mirror.git', 'source.git'])
      await git.ok(['init', '--quiet', '--bare', '--initial-branch=main', join(at('remote'), name)])
    remote = await gitRemote(at('remote'), `Basic ${Buffer.from(`mirror:${REMOTE_PASSWORD}`).toString('base64')}`)
    hooks = await receiver()
    consumer.write('settings.json', JSON.stringify(settings(), null, 2))
    forge = await startForge(
      consumer.write('forge.mjs', FORGE_MAIN),
      consumer.path,
      environment(at('data'), { FORGE_BACKUP_DIR: at('backups') })
    )
  })

  after(async () => {
    killGitCalls()
    const left = await Promise.allSettled([discardAll(), remote?.close(), hooks?.close(), slow?.close()])
    const failed = left.find((entry) => entry.status === 'rejected')
    if (failed !== undefined) throw failed.reason
  })

  describe('step 1: a Forge of the consumer’s own', () => {
    let home: Response
    let page: string

    before(async () => {
      home = await anonymous('/')
      page = await home.text()
    })

    it('answers on the origin it was started with', () => {
      expect(home.status).toBe(200)
    })

    it('shows the site name its settings give', () => {
      expect(page).toContain('Orchard Code')
    })

    it('is ready', async () => {
      expect((await anonymous('/readyz')).status).toBe(200)
    })
  })

  describe('step 2: an owner’s token from the command, beside the running instance', () => {
    let token: string

    before(() => {
      // why: what `consumer.run` returns passes through a file, and an owner's credential is never written to one
      const issued = consumer.node([consumer.write('token.mjs', TOKEN_MAIN), at('data')])
      if (issued.status !== 0) throw new Error(`the token was not issued.\n${issued.stderr}`)
      token = issued.stdout
      owner = { token }
      api = ownerApi(forge.origin, token)
    })

    it('carries the prefix the settings give', () => {
      expect(token.startsWith('e2e_')).toBe(true)
    })

    it('is taken by the API as the owner’s', async () => {
      expect((await api('GET', '/status')).status).toBe(200)
    })
  })

  describe('step 3: three repositories through the API', () => {
    let created: number[]

    before(async () => {
      const made = [
        await api('PUT', '/repositories/e2e/private', { visibility: 'private', defaultBranch: 'main' }),
        await api('PUT', '/repositories/e2e/public', { visibility: 'public', defaultBranch: 'main' }),
        await api('PUT', '/repositories/e2e/pulled', { visibility: 'private', defaultBranch: 'main' }),
      ]
      created = made.map((answer) => answer.status)
    })

    it('creates each', () => {
      expect(created).toEqual([201, 201, 201])
    })
  })

  describe('step 4: a history pushed, cloned and fetched with Git', () => {
    let pushed: { refs: string; objects: string }
    let cloned: { refs: string; objects: string; fsck: number | null }
    let byUrl: { head: string; expected: string }
    let fetched: { refs: string; objects: string; expectedRefs: string; expectedObjects: string }
    let both: { private: string; public: string }
    let oversized: { push: GitOutcome; before: string; after: string }

    before(async () => {
      source = at('source')
      await git.ok(['init', '--quiet', '--initial-branch=main', source])
      await commit(source, 'README.md', `${README_TEXT}\n`)
      await commit(source, 'press.bin', randomBytes(CHUNKED_BYTES))
      await commit(source, 'notes.txt', 'Three commits, one tag.\n')
      await git.ok(['tag', '--annotate', 'v1', '--message', 'The first press'], { cwd: source })
      for (const repository of ['e2e/private', 'e2e/public'])
        await git.ok(['push', urlOf(repository), 'main', 'v1'], { ...owner, cwd: source })
      pushed = { refs: await refsIn(source), objects: await objectsIn(source) }

      const mirror = at('clone-mirror')
      await git.ok(['clone', '--quiet', '--mirror', urlOf('e2e/private'), mirror], owner)
      cloned = {
        refs: await refsIn(mirror),
        objects: await objectsIn(mirror),
        fsck: (await git.run(['fsck', '--strict'], { cwd: mirror })).code,
      }

      // why: a token in the URL is sent only after a 401 asked for it, so this clone takes the challenge and the retry
      const work = at('clone-by-url')
      await git.ok(['clone', '--quiet', urlOf('e2e/private').replace('://', `://x:${owner.token}@`), work])
      byUrl = { head: await git.ok(['rev-parse', 'HEAD'], { cwd: work }), expected: await git.ok(['rev-parse', 'HEAD'], { cwd: source }) }

      await commit(source, 'second.txt', 'A second push.\n')
      for (const repository of ['e2e/private', 'e2e/public']) await git.ok(['push', urlOf(repository), 'main'], { ...owner, cwd: source })
      await git.ok(['fetch', '--quiet', 'origin'], { ...owner, cwd: mirror })
      fetched = {
        refs: await refsIn(mirror),
        objects: await objectsIn(mirror),
        expectedRefs: await refsIn(source),
        expectedObjects: await objectsIn(source),
      }
      both = { private: await refsAt(urlOf('e2e/private'), owner), public: await refsAt(urlOf('e2e/public'), owner) }

      // why: a shallow clone's push puts a `shallow` line on the wire beside `report-status-v2`, which the refusal must survive
      const shallow = at('clone-shallow')
      await git.ok(['clone', '--quiet', '--depth', '1', urlOf('e2e/public'), shallow], owner)
      await commit(shallow, 'oversized.bin', Buffer.alloc(OVERSIZED_BYTES))
      const push = await git.run(['push', 'origin', 'main'], { ...owner, cwd: shallow })
      oversized = { push, before: both.public, after: await refsAt(urlOf('e2e/public'), owner) }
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

    it('clones with the token in the URL, after the challenge', () => {
      expect(byUrl.head).toBe(byUrl.expected)
    })

    it('fetches the refs of a second push', () => {
      expect(fetched.refs).toBe(fetched.expectedRefs)
    })

    it('fetches the objects of a second push', () => {
      expect(fetched.objects).toBe(fetched.expectedObjects)
    })

    it('holds the same refs in both repositories', () => {
      expect(both.public).toBe(both.private)
    })

    it('ends a push of an object over the bound with exit code 1', () => {
      expect(oversized.push.code).toBe(1)
    })

    it('tells the client the object was too large', () => {
      expect(oversized.push.stderr).toContain('error: remote unpack failed: object too large')
    })

    it('reports the ref as rejected by the unpacker', () => {
      expect(oversized.push.stderr).toMatch(/ ! \[remote rejected\] .* \(unpacker error\)/)
    })

    it('leaves the refs as they were after the refused push', () => {
      expect(oversized.after).toBe(oversized.before)
    })
  })

  describe('step 5: without a token', () => {
    let privateClone: GitOutcome
    let publicClone: GitOutcome
    let push: GitOutcome
    let browser: Response
    let page: string

    before(async () => {
      privateClone = await git.run(['clone', '--quiet', urlOf('e2e/private'), at('anonymous-private')])
      publicClone = await git.run(['clone', '--quiet', urlOf('e2e/public'), at('anonymous-public')])
      await commit(at('anonymous-public'), 'unasked.txt', 'Nobody may push this.\n')
      push = await git.run(['push', 'origin', 'main'], { cwd: at('anonymous-public') })
      browser = await anonymous('/e2e/public.git/info/refs?service=git-upload-pack', { origin: 'https://elsewhere.example' })
      await browser.arrayBuffer()
      page = await (await anonymous('/e2e/public')).text()
    })

    it('refuses a clone of the private repository with exit code 128', () => {
      expect(privateClone.code).toBe(128)
    })

    it('serves a clone of the public repository', () => {
      expect(publicClone.code).toBe(0)
    })

    it('refuses a push to the public repository', () => {
      expect(push.code).not.toBe(0)
    })

    it('answers 403 to a request for the refs that carries `Origin`', () => {
      expect(browser.status).toBe(403)
    })

    it('shows the README as the consumer’s parser read it, a paragraph', () => {
      expect(page).toContain(`<p>${README_TEXT}</p>`)
    })
  })

  describe('step 6: mirrors with a remote of Git’s own', () => {
    let put: number[]
    let mirrored: { remote: string; forge: string }
    let diverged: { state: unknown; kept: string; remoteMain: string }
    let pulled: { forge: string; remote: string }
    let refused: GitOutcome

    before(async () => {
      const mirrorDir = join(at('remote'), 'mirror.git')
      const sourceDir = join(at('remote'), 'source.git')
      const stateOf = async (repository: string): Promise<Record<string, unknown>> =>
        ((await api('GET', `/repositories/${repository}/mirror`)).body?.['state'] ?? {}) as Record<string, unknown>
      const pushMirror = await api('PUT', '/repositories/e2e/private/mirror', {
        direction: 'push',
        url: urlOf('mirror', remote.origin),
        credential: 'standin',
      })

      await commit(source, 'mirrored.txt', 'A push the mirror follows.\n')
      await git.ok(['push', urlOf('e2e/private'), 'main'], { ...owner, cwd: source })
      const forgeRefs = await refsAt(urlOf('e2e/private'), owner)
      await waitUntil(async () => (await refsIn(mirrorDir)) === forgeRefs, { timeout: PUSH_MIRROR_MS, interval: 100 }).catch(
        () => undefined
      )
      mirrored = { remote: await refsIn(mirrorDir), forge: forgeRefs }

      // how: the remote's `main` moves to a commit Forge never had, so the next push cannot fast-forward it
      const tree = await git.ok(['rev-parse', 'main^{tree}'], { cwd: mirrorDir })
      const tip = await git.ok(['rev-parse', 'main'], { cwd: mirrorDir })
      const kept = await git.ok(['commit-tree', tree, '-p', tip, '-m', 'A commit only the remote has'], { cwd: mirrorDir })
      await git.ok(['update-ref', 'refs/heads/main', kept], { cwd: mirrorDir })
      await commit(source, 'after.txt', 'A push the remote cannot take.\n')
      await git.ok(['push', urlOf('e2e/private'), 'main'], { ...owner, cwd: source })
      const seen = (state: Record<string, unknown>): boolean => Object.keys((state['diverged'] ?? {}) as object).includes('refs/heads/main')
      await waitUntil(async () => seen(await stateOf('e2e/private')), { timeout: PUSH_MIRROR_MS, interval: 100 }).catch(() => undefined)
      diverged = {
        state: (await stateOf('e2e/private'))['diverged'],
        kept,
        remoteMain: await git.ok(['rev-parse', 'main'], { cwd: mirrorDir }),
      }

      await git.ok(['push', '--quiet', sourceDir, 'main', 'v1'], { cwd: source })
      const pullMirror = await api('PUT', '/repositories/e2e/pulled/mirror', {
        direction: 'pull',
        url: urlOf('source', remote.origin),
        credential: 'standin',
      })
      put = [pushMirror.status, pullMirror.status]
      const arrived = async (): Promise<boolean> => (await refsAt(urlOf('e2e/pulled'), owner)) === (await refsIn(sourceDir))
      await waitUntil(arrived, { timeout: PUSH_MIRROR_MS, interval: 100 }).catch(() => undefined)
      await commit(source, 'pulled.txt', 'A push to the remote that Forge pulls.\n')
      await git.ok(['push', '--quiet', sourceDir, 'main'], { cwd: source })
      await waitUntil(arrived, { timeout: PULL_MIRROR_MS, interval: 100 }).catch(() => undefined)
      pulled = { forge: await refsAt(urlOf('e2e/pulled'), owner), remote: await refsIn(sourceDir) }
      refused = await git.run(['push', urlOf('e2e/pulled'), 'main'], { ...owner, cwd: source })
    })

    it('takes both mirrors', () => {
      expect(put).toEqual([200, 200])
    })

    it('pushes a push on to the remote', () => {
      expect(mirrored.remote).toBe(mirrored.forge)
    })

    it('reports `main` diverged once the remote moved it by itself', () => {
      expect(Object.keys((diverged.state ?? {}) as object)).toEqual(['refs/heads/main'])
    })

    it('leaves the remote its own commit', () => {
      expect(diverged.remoteMain).toBe(diverged.kept)
    })

    it('pulls a push to the remote', () => {
      expect(pulled.forge).toBe(pulled.remote)
    })

    it('answers 403 to the owner’s push to a pulled repository', () => {
      expect(refused.stderr).toContain('error: 403')
    })
  })

  describe('step 7: a webhook that fails once', () => {
    let created: ApiAnswer
    let seen: Delivery[]
    let checks: { signed: boolean; webhook: boolean[]; event: string | null; delivery: string | null }[]

    before(async () => {
      created = await api('POST', '/repositories/e2e/public/hooks', { url: `${hooks.origin}/pushed`, events: ['push'], secret: 'e2e' })
      await git.ok(['push', urlOf('e2e/public'), 'main'], { ...owner, cwd: source })
      await waitUntil(() => hooks.deliveries.length >= 2, { timeout: PUSH_MIRROR_MS, interval: 50 }).catch(() => undefined)
      seen = hooks.deliveries.slice(0, 2)
      checks = consumer.run(
        async ({ deliveries, secret }) => {
          const { checkPushEvent, verifyForgeWebhook, verifyPushSignature } = await import('@hyperfrontend/forge/forge')
          const checked: { signed: boolean; webhook: boolean[]; event: string | null; delivery: string | null }[] = []
          for (const delivery of deliveries) {
            const event = checkPushEvent(JSON.parse(delivery.body))
            const headers = { 'x-forge-signature-256': delivery.signature }
            checked.push({
              signed: verifyPushSignature(delivery.body, delivery.signature, secret),
              webhook: [
                await verifyForgeWebhook(headers, delivery.body, secret),
                await verifyForgeWebhook(headers, delivery.body, `${secret}-x`),
              ],
              event: event?.event ?? null,
              delivery: event?.delivery ?? null,
            })
          }
          return checked
        },
        { args: { deliveries: seen, secret: HOOK_SECRET } }
      )
    })

    it('registers the hook', () => {
      expect(created.status).toBe(201)
    })

    it('delivers one push again after a 500', () => {
      expect(seen.map((delivery) => delivery.answered)).toEqual([500, 200])
    })

    it('signs both attempts with the hook’s secret', () => {
      expect(checks.map((check) => check.signed)).toEqual([true, true])
    })

    it('verifies both attempts from their headers with the webhook verifier, and refuses them under another secret', () => {
      expect(checks.map((check) => check.webhook)).toEqual([
        [true, false],
        [true, false],
      ])
    })

    it('sends an event the package’s own check takes', () => {
      expect(checks.map((check) => check.event)).toEqual(['push', 'push'])
    })

    it('gives both attempts one delivery id, in the header and in the body', () => {
      expect(seen.map((delivery) => delivery.delivery)).toEqual([checks[0]?.delivery, checks[0]?.delivery])
    })
  })

  describe('step 8: a backup asked for', () => {
    let asked: ApiAnswer
    let complete: boolean
    let named: string[]

    before(async () => {
      // why: a first boot starts a backup of its own, and one instance runs one backup at a time
      const running = (answer: ApiAnswer): boolean => answer.status === 409 && answer.body?.['code'] === 'backup-running'
      asked = await waitUntil(async () => ((answer) => (running(answer) ? undefined : answer))(await api('POST', '/backups')), {
        timeout: BACKUP_MS,
        interval: 1000,
      })
      const set = asked.body?.['set']
      const done = async (): Promise<boolean> =>
        (((await api('GET', '/backups')).body?.['sets'] ?? []) as { set: string; complete: boolean }[]).some(
          (entry) => entry.set === set && entry.complete
        )
      complete = await waitUntil(done, { timeout: BACKUP_MS, interval: 100 }).catch(() => false)
      const manifest = JSON.parse(readFileSync(join(at('backups'), 'manifests', `${String(set)}.json`), 'utf8')) as {
        repositories: { path: string }[]
      }
      named = manifest.repositories.map((repository) => repository.path).sort()
    })

    it('is taken', () => {
      expect(asked.status).toBe(202)
    })

    it('completes', () => {
      expect(complete).toBe(true)
    })

    it('names the three repositories in its manifest', () => {
      expect(named).toEqual(['e2e/private', 'e2e/public', 'e2e/pulled'])
    })
  })

  describe('step 10: the anonymous budget of one repository', () => {
    let statuses: number[]
    let retryAfter: string | null
    let anonymousClone: GitOutcome
    let ownerClone: GitOutcome

    before(async () => {
      statuses = []
      retryAfter = null
      // how: step 5's clone already spent some of the 16 MiB, so the refusal comes by the seventh fetch of 3 MiB
      while (statuses.length < 7 && statuses.at(-1) !== 503) {
        const answer = await anonymous('/e2e/public/raw/main/press.bin')
        retryAfter = answer.headers.get('retry-after')
        await answer.arrayBuffer()
        statuses.push(answer.status)
      }
      anonymousClone = await git.run(['clone', '--quiet', urlOf('e2e/public'), at('budget-anonymous')])
      ownerClone = await git.run(['clone', '--quiet', urlOf('e2e/public'), at('budget-owner')], owner)
    })

    it('answers 503 by the seventh anonymous fetch of the file', () => {
      expect(statuses.at(-1)).toBe(503)
    })

    // why: the code of the refusal goes to the instance's report and the body is the status text, so a client learns the budget's window from `Retry-After`
    it('tells the client when to come back in whole seconds', () => {
      expect(retryAfter).toMatch(/^[1-9][0-9]*$/)
    })

    it('asks the client to come back within the hour, as a budget of one hour does', () => {
      expect(Number(retryAfter)).toBeLessThanOrEqual(3600)
    })

    it('refuses an anonymous clone from then on', () => {
      expect(anonymousClone.code).not.toBe(0)
    })

    it('still serves the same clone with a token', () => {
      expect(ownerClone.code).toBe(0)
    })
  })

  describe('step 11: a clone whose client is killed', () => {
    let children: { during: number; after: number }

    before(async () => {
      const transport = async (): Promise<number> =>
        ((await api('GET', '/status')).body?.['children'] as { transport: number } | undefined)?.transport ?? -1
      await commit(source, 'slow.bin', randomBytes(SLOW_CLONE_BYTES))
      await git.ok(['push', urlOf('e2e/public'), 'main'], { ...owner, cwd: source })
      const through = await relay(Number(new URL(forge.origin).port), RELAY_BYTES_PER_SECOND)
      slow = through
      const clone = git.start(['clone', '--quiet', urlOf('e2e/public', through.origin), at('clone-slow')], owner)
      await waitUntil(() => through.passed() >= RELAY_PASSED_BYTES, { timeout: PUSH_MIRROR_MS, interval: 20 }).catch(() => undefined)
      const during = await transport()
      clone.kill()
      await clone.done
      const gone = await waitUntil(async () => (await transport()) === 0, { timeout: CHILD_GONE_MS, interval: 50 }).catch(() => false)
      children = { during, after: gone ? 0 : await transport() }
    })

    it('holds a transport child while the clone is read', () => {
      expect(children.during).toBe(1)
    })

    it('holds none once the client is gone', () => {
      expect(children.after).toBe(0)
    })
  })

  describe('step 9: a stop, a restore and a second instance', () => {
    let exit: ChildExit
    let first: string
    let intoFull: Restored
    let intoNew: Restored
    let second: { refs: string }

    before(async () => {
      first = await refsAt(urlOf('e2e/private'), owner)
      sendSignal(forge.service.child, 'SIGTERM')
      exit = await ended(forge.service)

      const restore = (target: string): Restored =>
        consumer.run(
          async ({ backups, target }) => {
            const { directoryBackupStore, restoreForge } = await import('@hyperfrontend/forge/service')
            return restoreForge({ store: directoryBackupStore(backups), set: 'latest', target, tenant: 'e2e' }).then(
              (summary) => ({
                refused: null,
                repositories: summary.repositories.map((repository) => [repository.path, repository.heads] as const),
              }),
              (error: Error) => ({ refused: error.message, repositories: [] })
            )
          },
          { args: { backups: at('backups'), target }, timeout: BACKUP_MS }
        )
      intoFull = restore(at('source'))
      intoNew = restore(at('restored'))

      forge = await startForge(join(consumer.path, 'forge.mjs'), consumer.path, environment(at('restored'), { FORGE_OUTBOUND: 'off' }))
      // why: an instance starts before its boot's pass has prepared the repositories it found, and answers 503 `repository-preparing` with `Retry-After` for each the pass has not reached, as a client is told to come back
      await waitUntil(async () => (await git.run(['ls-remote', urlOf('e2e/private')], owner)).code === 0, {
        timeout: PREPARED_MS,
        interval: 100,
      }).catch(() => undefined)
      await git.ok(['clone', '--quiet', '--mirror', urlOf('e2e/private'), at('clone-restored')], owner)
      second = { refs: await refsIn(at('clone-restored')) }
    })

    it('stops cleanly on the signal', () => {
      expect(exit).toEqual(cleanSignalExit('SIGTERM'))
    })

    it('refuses to restore into a directory that holds files', () => {
      expect(intoFull.refused).toBe('the target holds files; restore into an empty directory')
    })

    it('restores every repository with the refs the set recorded', () => {
      expect(intoNew.repositories).toEqual([
        ['e2e/private', 'match'],
        ['e2e/public', 'match'],
        ['e2e/pulled', 'match'],
      ])
    })

    it('serves the first instance’s refs from the restored directory', () => {
      expect(second.refs).toBe(first)
    })
  })
})
