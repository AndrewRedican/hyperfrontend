import type { Logger } from '@hyperfrontend/logging'
import type { Tree } from '@hyperfrontend/project-scope/vfs'
import type { GitClient } from '../../git/factory'
import type { Registry } from '../../registry/models/registry'
import type { RepositoryResolution } from '../../repository/models/resolution'
import type { FlowContext } from '../models/types'
import { createMemoryTree } from '@hyperfrontend/project-scope/vfs'
import { createMock, describe, expect, it } from '@hyperfrontend/testing'
import { createResolveRepositoryStep } from './resolve-repository'

/** An inferred resolution that declares a Forge instance and a Forgejo on a neutral hostname. */
const DECLARED: RepositoryResolution = {
  mode: 'inferred',
  hosts: {
    'git.example.com': { kind: 'forge' },
    'code.example.com': { kind: 'forgejo', origin: 'http://code.example.com:3000' },
  },
}

/**
 * The context of the step for `libs/test`, with a manifest stating a repository and an `origin` remote.
 *
 * @param repository - The setting under test
 * @param sources - The manifest's repository field and the remote, each absent when not given
 * @param sources.manifest - What the project's manifest states as its repository
 * @param sources.remote - The `origin` remote's URL
 * @returns What the step runs against, with nothing else configured
 */
function contextWith(repository: RepositoryResolution, sources: { manifest?: string; remote?: string }): FlowContext {
  const tree: Tree = createMemoryTree(
    sources.manifest === undefined
      ? {}
      : { '/workspace/libs/test/package.json': JSON.stringify({ name: '@test/pkg', repository: sources.manifest }) }
  )
  return {
    workspaceRoot: '/workspace',
    projectName: 'lib-test',
    projectRoot: '/workspace/libs/test',
    packageName: '@test/pkg',
    tree,
    registry: createMock<Registry>(),
    git: createMock<GitClient>({ getRemoteUrl: () => sources.remote ?? null }),
    logger: createMock<Logger>(),
    config: { preset: 'conventional', repository },
    state: {},
  }
}

describe('resolve-repository step with declared hosts', () => {
  it('infers a repository on a declared Forge host from the manifest', async () => {
    const result = await createResolveRepositoryStep().execute(contextWith(DECLARED, { manifest: 'https://git.example.com/team/app.git' }))
    expect(result.stateUpdates?.repositoryConfig).toEqual({ platform: 'forge', baseUrl: 'https://git.example.com/team/app' })
  })

  it('infers a repository on a declared Forgejo host with a neutral hostname from the remote, at its declared origin', async () => {
    const result = await createResolveRepositoryStep().execute(contextWith(DECLARED, { remote: 'git@code.example.com:team/app.git' }))
    expect(result.stateUpdates?.repositoryConfig).toEqual({ platform: 'forgejo', baseUrl: 'http://code.example.com:3000/team/app' })
  })

  it.each([
    ['the manifest', { manifest: 'https://git.example.com/team/app.git' }],
    ['the remote', { remote: 'git@code.example.com:team/app.git' }],
  ])('infers nothing from %s on a host nobody declared', async (_source, sources) => {
    const result = await createResolveRepositoryStep().execute(contextWith({ mode: 'inferred' }, sources))
    expect({ status: result.status, stateUpdates: result.stateUpdates }).toEqual({ status: 'skipped', stateUpdates: undefined })
  })
})
