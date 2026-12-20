import type { Forgejo, Received } from './__test-utils__/forgejo'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { runPushCommand } from '../git-hooks/command'
import { startForgejo } from './__test-utils__/forgejo'
import { HELPER_TOKEN, useRepository } from './__test-utils__/repository'

/** What a push answered and wrote. */
interface Pushed {
  /** The exit code. */
  readonly code: number
  /** What it wrote to its stream. */
  readonly written: string
}

describe('hf push and the change request', () => {
  const repository = useRepository()

  /**
   * Starts a stand-in host, declares the remote's host as it and turns opening on.
   *
   * @param settings - Settings beside the declared host
   * @param start - The stand-in's pull requests and answers
   * @returns The stand-in
   */
  async function hostAt(settings: Record<string, unknown> = {}, ...start: Parameters<typeof startForgejo>): Promise<Forgejo> {
    const host = await startForgejo(...start)
    repository().configure({
      changeRequests: { open: true, hosts: { 'code.test': { kind: 'forgejo', origin: host.origin } }, ...settings },
    })
    return host
  }

  /**
   * Runs `hf push` in the repository.
   *
   * @param argv - The arguments after `push`
   * @returns The exit code and what was written
   */
  async function push(argv: readonly string[]): Promise<Pushed> {
    let written = ''
    const code = await runPushCommand(argv, { root: repository().root, sink: { write: (text: string) => (written += text) } })
    return { code, written }
  }

  /**
   * The pull requests the stand-in was asked to open.
   *
   * @param host - The stand-in
   * @returns The body of each
   */
  function opened(host: Forgejo): unknown[] {
    return host.received.filter((request: Received) => request.method === 'POST').map((request) => request.body)
  }

  it('opens a change request for the branch it pushed, and says where', async () => {
    const host = await hostAt()
    expect(await push(['-u', 'origin', 'feature'])).toEqual({
      code: 0,
      written: `hf push: change request ${host.origin}/acme/app/pulls/1\n`,
    })
  })

  it('opens it from the branch to the default branch, titled by the only commit and described by its body', async () => {
    const host = await hostAt()
    await push(['-u', 'origin', 'feature'])
    expect(opened(host)).toEqual([
      { head: 'feature', base: 'main', title: 'feat: add a page', body: 'The page lists the runs.\n\nIt reads them once.' },
    ])
  })

  it('titles a branch of several commits by the oldest and lists every subject, the oldest first', async () => {
    const host = await hostAt()
    repository().commit('fix: keep the order')
    await push(['-u', 'origin', 'feature'])
    expect(opened(host)).toEqual([
      expect.objectContaining({ title: 'feat: add a page', body: '- feat: add a page\n- fix: keep the order' }),
    ])
  })

  it('leaves merges out of the list', async () => {
    const host = await hostAt()
    repository().git(['checkout', '-q', '-b', 'side', 'main'])
    repository().commit('docs: say so')
    repository().git(['checkout', '-q', 'feature'])
    repository().git(['merge', '-q', '--no-ff', '-m', 'Merge side', 'side'])
    await push(['-u', 'origin', 'feature'])
    expect((opened(host)[0] as { body: string }).body.split(/\r?\n/).sort()).toEqual(['- docs: say so', '- feat: add a page'])
  })

  it('takes the title, the body file and the base the command line gives', async () => {
    const host = await hostAt()
    repository().git(['push', '-q', 'origin', 'main:release'])
    const file = join(repository().root, '..', 'PR.md')
    repository().commit('fix: keep the order')
    writeFileSync(file, '## What\n\nA page.\n')
    await push(['--title=Add the runs page', `--body-file=${file}`, '--base=release', '-u', 'origin', 'feature'])
    expect(opened(host)).toEqual([{ head: 'feature', base: 'release', title: 'Add the runs page', body: '## What\n\nA page.\n' }])
  })

  it('makes the proposal of the pushed commit alone where the clone holds no copy of the base', async () => {
    const host = await hostAt()
    repository().commit('fix: keep the order', 'The rows stay sorted.')
    repository().git(['update-ref', '-d', 'refs/remotes/origin/main'])
    await push(['--base=main', '-u', 'origin', 'feature'])
    expect(opened(host)).toEqual([expect.objectContaining({ title: 'fix: keep the order', body: 'The rows stay sorted.' })])
  })

  it('finds the change request a branch already has, and opens none', async () => {
    const host = await hostAt({}, [{ head: 'feature', base: 'main', title: 'feat: add a page' }])
    expect({ pushed: await push(['-u', 'origin', 'feature']), opened: opened(host) }).toEqual({
      pushed: { code: 0, written: `hf push: change request ${host.origin}/acme/app/pulls/1 (already open)\n` },
      opened: [],
    })
  })

  it('finds on a second push the change request the first opened', async () => {
    const host = await hostAt()
    await push(['-u', 'origin', 'feature'])
    repository().commit('fix: keep the order')
    expect(await push([])).toEqual({ code: 0, written: `hf push: change request ${host.origin}/acme/app/pulls/1 (already open)\n` })
  })

  it('reaches the host with the token of the repository credential helper', async () => {
    const host = await hostAt()
    await push(['-u', 'origin', 'feature'])
    expect(host.received.map((request) => request.authorization)).toEqual([`token ${HELPER_TOKEN}`, `token ${HELPER_TOKEN}`])
  })

  it('prefers the token the adapter reads from the environment for its server', async () => {
    const host = await hostAt()
    jest.stubEnv('FORGEJO_TOKEN', 'variable-token')
    jest.stubEnv('FORGEJO_SERVER_URL', host.origin)
    await repository().hang()
    await push(['-u', 'origin', 'feature'])
    expect(host.received.map((request) => request.authorization)).toEqual(['token variable-token', 'token variable-token'])
  })

  it('says why it opens nothing where no credential is found, and exits 0', async () => {
    const host = await hostAt()
    repository().helper('nothing')
    expect(await push(['-u', 'origin', 'feature'])).toEqual({
      code: 0,
      written: `hf push: pushed; no change request: There is no token for ${host.origin}: FORGEJO_TOKEN holds one for the server FORGEJO_SERVER_URL names.\n`,
    })
  })

  it('says why it opens nothing on a host nobody claims', async () => {
    repository().configure({})
    expect(await push(['--change-request', '-u', 'origin', 'feature'])).toEqual({
      code: 0,
      written:
        'hf push: pushed; no change request: the remote is on a host nobody claims; declare it under changeRequests.hosts in hooks.config.ts\n',
    })
  })

  it('says a Forge instance has no change requests', async () => {
    repository().configure({ changeRequests: { hosts: { 'code.test': { kind: 'forge' } } } })
    expect((await push(['--change-request', '-u', 'origin', 'feature'])).written).toBe(
      "hf push: pushed; no change request: Forge v0 has no change requests; they are on the mirror's host\n"
    )
  })

  it('says a host of a kind without an adapter has no change requests here', async () => {
    repository().configure({ changeRequests: { hosts: { 'code.test': { kind: 'bitbucket' } } } })
    expect((await push(['--change-request', '-u', 'origin', 'feature'])).written).toBe(
      'hf push: pushed; no change request: bitbucket has no change-request adapter\n'
    )
  })

  it('asks for the base where the remote names no default branch', async () => {
    await hostAt()
    repository().git(['remote', 'set-head', 'origin', '--delete'])
    expect(await push(['-u', 'origin', 'feature'])).toEqual({
      code: 0,
      written: 'hf push: pushed; no change request: name the base with --base=<branch>, or run git remote set-head origin --auto\n',
    })
  })

  it('says why it opens nothing for a branch with no commit its base lacks', async () => {
    await hostAt()
    repository().git(['reset', '-q', '--hard', 'main'])
    expect(await push(['-u', 'origin', 'feature'])).toEqual({
      code: 0,
      written: 'hf push: pushed; no change request: feature has no commit that main lacks\n',
    })
  })

  it('says how to name a push remote where the branch has none', async () => {
    await hostAt()
    repository().git(['config', 'push.default', 'current'])
    expect(await push([])).toEqual({
      code: 0,
      written: 'hf push: pushed; no change request: the branch has no push remote; push with hf push -u <remote> feature\n',
    })
  })

  it('opens nothing and says nothing for a push of the base branch', async () => {
    const host = await hostAt()
    repository().git(['checkout', '-q', 'main'])
    repository().commit('fix: on main')
    expect({ pushed: await push(['origin', 'main']), received: host.received }).toEqual({ pushed: { code: 0, written: '' }, received: [] })
  })

  it('opens nothing and says nothing under --no-change-request', async () => {
    const host = await hostAt()
    expect({ pushed: await push(['--no-change-request', '-u', 'origin', 'feature']), received: host.received }).toEqual({
      pushed: { code: 0, written: '' },
      received: [],
    })
  })

  it('opens nothing and says nothing where the settings turn opening off', async () => {
    const host = await hostAt({ open: false })
    expect({ pushed: await push(['-u', 'origin', 'feature']), received: host.received }).toEqual({
      pushed: { code: 0, written: '' },
      received: [],
    })
  })

  it('opens nothing and says nothing where the settings leave opening out', async () => {
    const host = await startForgejo()
    repository().configure({ changeRequests: { hosts: { 'code.test': { kind: 'forgejo', origin: host.origin } } } })
    expect({ pushed: await push(['-u', 'origin', 'feature']), received: host.received }).toEqual({
      pushed: { code: 0, written: '' },
      received: [],
    })
  })

  it('opens a change request under --change-request where the settings turn opening off', async () => {
    const host = await hostAt({ open: false })
    expect(await push(['--change-request', '-u', 'origin', 'feature'])).toEqual({
      code: 0,
      written: `hf push: change request ${host.origin}/acme/app/pulls/1\n`,
    })
  })

  it('refuses a title on a push that opens nothing', async () => {
    await hostAt({ open: false })
    await expect(push(['--title=Add a page', '-u', 'origin', 'feature'])).rejects.toThrow(
      '--title opens nothing by itself: add --change-request, or set changeRequests.open to true in hooks.config.ts'
    )
  })

  it('refuses a title on a push that opens nothing before the branch is pushed', async () => {
    await hostAt({ open: false })
    await push(['--title=Add a page', '-u', 'origin', 'feature']).catch(() => null)
    expect(repository().git(['--git-dir', repository().bare, 'branch', '--list', 'feature'])).toBe('')
  })

  it('pushes the branch it opens the change request for', async () => {
    await hostAt()
    await push(['-u', 'origin', 'feature'])
    expect(repository().git(['--git-dir', repository().bare, 'rev-parse', 'feature'])).toBe(repository().git(['rev-parse', 'feature']))
  })

  it('exits with the code of a push that failed, and opens nothing', async () => {
    const host = await hostAt()
    expect({ pushed: await push(['origin', 'no-such-branch']), received: host.received }).toEqual({
      pushed: { code: 1, written: '' },
      received: [],
    })
  })

  it('refuses a flag written without its =', async () => {
    await hostAt()
    await expect(push(['--base', 'main', 'origin', 'feature'])).rejects.toThrow('--base takes its value after =, as --base=<value>')
  })

  it('refuses a flag written without its = before the push steps run', async () => {
    const host = await startForgejo()
    repository().configure({
      push: [{ name: 'mark', run: ['node', '-e', "require('node:fs').writeFileSync('marked', '')"] }],
      changeRequests: { hosts: { 'code.test': { kind: 'forgejo', origin: host.origin } } },
    })
    await push(['--title', 'Add a page', 'origin', 'feature']).catch(() => undefined)
    expect(existsSync(join(repository().root, 'marked'))).toBe(false)
  })

  it('runs the push steps before it pushes and opens', async () => {
    const host = await startForgejo()
    repository().configure({
      push: [{ name: 'mark', run: ['node', '-e', "require('node:fs').writeFileSync('marked', '')"] }],
      changeRequests: { open: true, hosts: { 'code.test': { kind: 'forgejo', origin: host.origin } } },
    })
    await push(['-u', 'origin', 'feature'])
    expect(existsSync(join(repository().root, 'marked'))).toBe(true)
  })

  it('says the host refused, and exits 1', async () => {
    await hostAt({}, [], (request) =>
      request.method === 'POST' ? { status: 422, body: { message: 'head and base are the same' } } : undefined
    )
    expect(await push(['-u', 'origin', 'feature'])).toEqual({
      code: 1,
      written:
        'hf push: pushed; the host refused to open the change request: Forgejo answered 422 to POST /repos/acme/app/pulls: head and base are the same\n',
    })
  })

  it('says the host did not answer, and to push again, and exits 1', async () => {
    await hostAt({}, [], () => ({ status: 503, body: { message: 'down' } }))
    expect(await push(['-u', 'origin', 'feature'])).toEqual({
      code: 1,
      written: 'hf push: pushed; the host did not answer (503); run hf push again to open it\n',
    })
  })
})
