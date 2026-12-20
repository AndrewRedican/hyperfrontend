import type { Forgejo } from './__test-utils__/forgejo'
import { beforeEach } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runPushCommand } from '../git-hooks/command'
import { startForgejo } from './__test-utils__/forgejo'
import { useRepository } from './__test-utils__/repository'

/** What a push opened and said. */
interface Outcome {
  /** What the push wrote to its stream. */
  readonly written: string
  /** How many requests reached the host. */
  readonly requests: number
}

describe('the pushes hf push opens a change request for', () => {
  const repository = useRepository()
  let host: Forgejo

  beforeEach(async () => {
    host = await startForgejo()
    repository().configure({ changeRequests: { open: true, hosts: { 'code.test': { kind: 'forgejo', origin: host.origin } } } })
    repository().git(['tag', 'v1'])
    // why: a remote takes push options only where it says it does
    repository().git(['--git-dir', repository().bare, 'config', 'receive.advertisePushOptions', 'true'])
  })

  /**
   * Runs `hf push` in the repository.
   *
   * @param argv - The arguments after `push`
   * @returns What it said, and how many requests reached the host
   */
  async function outcomeOf(argv: readonly string[]): Promise<Outcome> {
    let written = ''
    await runPushCommand(argv, { root: repository().root, sink: { write: (text: string) => (written += text) } })
    return { written, requests: host.received.length }
  }

  it.each([
    ['--dry-run', ['--dry-run', 'origin', 'feature']],
    ['--dry-run written with a value', ['--dry-run=true', 'origin', 'feature']],
    ['-n', ['-n', 'origin', 'feature']],
    ['-n in a bundle', ['-un', 'origin', 'feature']],
    ['-n first in a bundle', ['-nf', 'origin', 'feature']],
    ['--delete', ['--delete', 'origin', 'feature']],
    ['-d', ['-d', 'origin', 'feature']],
    ['--tags', ['--tags', 'origin']],
    ['--all', ['--all', 'origin']],
    ['--branches', ['--branches', 'origin']],
    ['--mirror', ['--mirror', 'origin']],
    ['--prune', ['--prune', 'origin', 'feature']],
    ['--repo', ['--repo=origin']],
    ['three positional arguments', ['origin', 'feature', 'main']],
    ['a remote that is an address', ['git@code.test:acme/app.git', 'feature']],
    ['a refspec with a destination', ['origin', 'feature:feature']],
    ['another branch', ['origin', 'main']],
    ['a tag', ['origin', 'v1']],
    ['a push option taken for the remote', ['-o', 'origin', 'feature']],
  ])('opens nothing and says nothing for %s', async (_, argv) => {
    expect(await outcomeOf(argv)).toEqual({ written: '', requests: 0 })
  })

  it('opens nothing and says nothing on a detached head', async () => {
    repository().git(['checkout', '-q', '--detach'])
    expect(await outcomeOf(['origin', 'HEAD:refs/heads/feature'])).toEqual({ written: '', requests: 0 })
  })

  it.each([['upstream'], ['tracking']])('opens nothing where push.default is %s and the upstream has another name', async (mode) => {
    repository().git(['push', '-q', 'origin', 'feature:other'])
    repository().git(['branch', '-q', '--set-upstream-to=origin/other'])
    repository().git(['config', 'push.default', mode])
    expect(await outcomeOf([])).toEqual({ written: '', requests: 0 })
  })

  it('opens nothing and says nothing where the remote has a push refspec of its own', async () => {
    repository().git(['config', 'push.default', 'current'])
    repository().git(['config', 'remote.origin.push', 'refs/heads/feature:refs/heads/other'])
    expect(await outcomeOf(['-u', 'origin', 'feature'])).toEqual({ written: '', requests: 0 })
  })

  it.each([
    ['the current branch named', ['-u', 'origin', 'feature']],
    ['HEAD named', ['-u', 'origin', 'HEAD']],
    ['a remote alone', ['-u', 'origin']],
    ['a push option and its value', ['-o', 'ci.skip', '-u', 'origin', 'feature']],
    ['--push-option and its value', ['--push-option', 'ci.skip', '-u', 'origin', 'feature']],
    ['options that push the same branch', ['--force', '--no-verify', '-uf', 'origin', 'feature']],
  ])('opens one for %s', async (_, argv) => {
    repository().git(['config', 'push.default', 'current'])
    expect((await outcomeOf(argv)).written).toBe(`hf push: change request ${host.origin}/acme/app/pulls/1\n`)
  })

  it('opens one where push.default is upstream and the upstream has the branch name', async () => {
    repository().git(['push', '-q', '-u', 'origin', 'feature'])
    repository().git(['config', 'push.default', 'upstream'])
    expect((await outcomeOf([])).written).toBe(`hf push: change request ${host.origin}/acme/app/pulls/1\n`)
  })
})
