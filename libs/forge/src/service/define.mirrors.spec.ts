import type { GitRemote, GitRemoteSetup } from './__test-utils__/git-remote'
import type { SpecForgeSetup } from './__test-utils__/service'
import type { MirrorStateDocument } from './mirror/state'
import type { RegistryCollections, RepositoryRecord } from './registry/documents'
import { join } from 'node:path'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { gitClient } from './__test-utils__/git-client'
import { gitRemote } from './__test-utils__/git-remote'
import { OWNED } from './__test-utils__/owner'
import { SETTINGS, startForge } from './__test-utils__/service'
import { memoryStores } from './__test-utils__/stores'
import { startTransport } from './__test-utils__/transport'
import { WAIT_MS } from './__test-utils__/wait'
import { registryCollections } from './registry/documents'

const ID = 'a'.repeat(32)
const MAIN = 'refs/heads/main'

/** What an instance is started on when a repository of it already pulls from a remote. */
interface Seeded {
  /** The remote, which serves `widgets` with one commit on `main`. */
  readonly remote: GitRemote
  /** The commit of the remote's branch. */
  readonly first: string
  /** The registry's collections over the stores of the setup. */
  readonly collections: RegistryCollections
  /** The data directory, the stores and the settings to start the instance with. */
  readonly setup: SpecForgeSetup
}

describe('an instance and its mirrors', () => {
  const temp = useTempDir()

  /**
   * Prepares an instance that has yet to start: a remote that serves `widgets`, and stores and a data directory that already hold a
   * repository pulling from it, so the first turn of its schedule finds the mirror.
   *
   * @param remoteSetup - What differs from a remote that serves anyone.
   * @returns The remote, its commit, the collections and what the instance is started with.
   */
  const seeded = async (remoteSetup: Omit<GitRemoteSetup, 'root'> = {}): Promise<Seeded> => {
    const remote = await gitRemote({ ...remoteSetup, root: temp.resolve('remote') })
    const client = gitClient(temp.mkdir('client'))
    const work = temp.mkdir('work')
    client.local(['init', '--quiet', '--initial-branch=main'], work)
    client.commit(work, { 'README.md': 'Widgets\n' }, 'first')
    client.local(['init', '--quiet', '--bare', '--initial-branch=main', temp.resolve('remote', 'widgets.git')], temp.path)
    client.local(['push', '--quiet', temp.resolve('remote', 'widgets.git'), 'main'], work)
    client.local(
      ['init', '--quiet', '--bare', '--initial-branch=main', join(temp.mkdir(join('data', 'repositories')), `${ID}.git`)],
      temp.path
    )
    const stores = memoryStores(() => 1765238400000)
    const collections = registryCollections(stores.metadata)
    const record: RepositoryRecord = {
      schema: 1,
      id: ID,
      namespace: 'acme',
      name: 'widgets',
      visibility: 'private',
      defaultBranch: 'main',
      description: null,
      pushLimitBytes: 1048576,
      allowForcePush: false,
      mirror: { direction: 'pull', url: `${remote.origin}/widgets.git`, credential: null },
      createdAt: 0,
      createdBy: 'command',
      sizeBytes: null,
      sizeMeasuredAt: null,
    }
    await collections.repositories.put('forge', 'acme/widgets', record, null)
    return {
      remote,
      first: client.local(['rev-parse', 'HEAD'], work).stdout.trim(),
      collections,
      setup: { dataDir: temp.resolve('data'), stores, settings: { ...SETTINGS, outbound: [remote.origin] } },
    }
  }

  it('pulls the mirror of a repository once it has started, and records the refs as a push records them', async () => {
    const { first, collections, setup } = await seeded()
    const forge = await startForge(setup)
    await waitUntil(async () => (await collections.mirrorState.get('forge', ID))?.value['lastAttemptAt'], { timeout: WAIT_MS })
    const recorded = (await collections.refs.get('forge', ID))?.value.refs
    await forge.stop()
    expect(recorded).toEqual({ [MAIN]: first })
  })

  it('contacts no mirror while outbound work is off, from its start to its stop', async () => {
    const { remote, setup } = await seeded()
    const forge = await startForge({ ...setup, env: { FORGE_OUTBOUND: 'off' } })
    // why: a schedule's first turn is due as soon as it starts, so an answered request, which takes turns of the loop, is past the moment one would have run
    await forge.send('GET', '/readyz')
    await forge.stop()
    expect(remote.requests).toEqual([])
  })

  it('stops without waiting for a remote that fell silent in the middle of a fetch', async () => {
    const { remote, setup } = await seeded({ answer: () => 'never' })
    const forge = await startForge(setup)
    await remote.arrival(1)
    const code = await forge.stop()
    await remote.close()
    expect(code).toBe(0)
  })

  it('sends a push it took on to the remote of a push mirror', async () => {
    const remote = await gitRemote({ root: temp.resolve('remote') })
    const transport = await startTransport(temp.path, { settings: { ...OWNED, outbound: [remote.origin] } })
    const target = temp.resolve('remote', 'public.git')
    transport.client.local(['init', '--quiet', '--bare', '--initial-branch=main', target], temp.path)
    const mirror = { direction: 'push', url: `${remote.origin}/public.git`, credential: null }
    await transport.api('PUT', '/repositories/acme/public/mirror', transport.owner, mirror)
    await transport.client.run(['push', '--quiet', transport.url('public'), 'main'], transport.token, transport.work)
    const collections = registryCollections(transport.forge.stores.metadata)
    const id = (await collections.repositories.get('forge', 'acme/public'))?.value.id as string
    const mirrored = async (): Promise<unknown> =>
      ((await collections.mirrorState.get('forge', id))?.value as MirrorStateDocument | undefined)?.lastMirrored[MAIN]
    await waitUntil(mirrored, { timeout: WAIT_MS })
    await transport.forge.stop()
    expect(transport.client.local(['--git-dir', target, 'rev-parse', MAIN], temp.path).stdout).toBe(
      transport.client.local(['rev-parse', 'HEAD'], transport.work).stdout
    )
  })
})
