import { execFileSync } from 'node:child_process'
import { chmodSync } from 'node:fs'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { captureStdio } from '@hyperfrontend/testing/process'
import { setAsideStaged } from '@hyperfrontend/versioning/git/operations'
import { createBatchCommit } from './create-batch-commit'

const repository = useTempDir({
  prefix: 'batch-commit-',
  tree: { 'libs/a/package.json': '{ "version": "1.0.0" }\n', 'libs/b/package.json': '{ "version": "2.0.0" }\n' },
})

/**
 * Runs git in the temporary repository.
 *
 * @param args - The git arguments
 * @returns What git printed, trimmed
 */
function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: repository.path, encoding: 'utf8' }).trim()
}

/**
 * Turns the temporary directory into a repository with one commit, whose identity is its own,
 * and bumps both manifests without staging them.
 */
function bumpedRepository(): void {
  git('init', '-q')
  git('config', 'user.name', 'fixture')
  git('config', 'user.email', 'fixture@localhost')
  git('config', 'commit.gpgsign', 'false')
  git('add', '-A')
  git('commit', '-q', '-m', 'base')
  repository.write('libs/a/package.json', '{ "version": "1.0.1" }\n')
  repository.write('libs/b/package.json', '{ "version": "2.0.1" }\n')
}

describe('createBatchCommit', () => {
  it('refuses a commit of no files', async () => {
    await expect(createBatchCommit(repository.path, [], ['lib-a'])).rejects.toThrow('No files to commit')
  })

  it('refuses a commit that names no libraries', async () => {
    await expect(createBatchCommit(repository.path, ['libs/a/package.json'], [])).rejects.toThrow(
      'No libraries to include in commit message'
    )
  })

  it('fails when git cannot stage a file', async () => {
    bumpedRepository()
    await expect(createBatchCommit(repository.path, ['libs/missing/package.json'], ['lib-a'])).rejects.toThrow(
      'Failed to stage files for commit'
    )
  })

  it('answers the hash of the commit it made', async () => {
    bumpedRepository()
    const hash = await createBatchCommit(repository.path, ['libs/a/package.json'], ['lib-a'])
    expect(hash).toBe(git('rev-parse', 'HEAD'))
  })

  it('names every library in the subject, in the order given, however long the list', async () => {
    bumpedRepository()
    const libraries = Array.from({ length: 12 }, (_, index) => `lib-with-a-long-name-${index}`)
    await createBatchCommit(repository.path, ['libs/a/package.json'], libraries)
    expect(git('log', '-1', '--format=%B')).toBe(`chore: update versions for ${libraries.join(', ')}`)
  })

  it('commits the files it is given, and leaves every other edit uncommitted', async () => {
    bumpedRepository()
    await createBatchCommit(repository.path, ['libs/a/package.json'], ['lib-a'])
    expect({
      committed: git('show', '--name-only', '--format=', 'HEAD'),
      uncommitted: git('status', '--porcelain'),
    }).toEqual({
      committed: 'libs/a/package.json',
      uncommitted: 'M libs/b/package.json',
    })
  })

  it('commits past a pre-commit hook that would refuse', async () => {
    bumpedRepository()
    chmodSync(repository.write('.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n'), 0o755)
    const hash = await createBatchCommit(repository.path, ['libs/a/package.json'], ['lib-a'])
    expect(hash).toBe(git('rev-parse', 'HEAD'))
  })

  describe('with something else staged', () => {
    /**
     * Bumps the repository and stages a note of the person's own beside the bumps.
     */
    function withNoteStaged(): void {
      bumpedRepository()
      repository.write('notes.md', 'mine\n')
      git('add', 'notes.md')
    }

    /**
     * Makes the batch commit and answers what it printed.
     *
     * @returns Everything written to stdout and stderr
     */
    async function printed(): Promise<string> {
      const stdio = captureStdio()
      try {
        await createBatchCommit(repository.path, ['libs/a/package.json'], ['lib-a'])
      } finally {
        stdio.restore()
      }
      return `${stdio.stdout()}${stdio.stderr()}`
    }

    /**
     * Makes the batch commit and answers what it threw.
     *
     * @returns The error, or undefined when the commit was made
     */
    async function failure(): Promise<Error | undefined> {
      return createBatchCommit(repository.path, ['libs/a/package.json'], ['lib-a']).then(
        () => undefined,
        (error: Error) => error
      )
    }

    it('commits the batch alone', async () => {
      withNoteStaged()
      await createBatchCommit(repository.path, ['libs/a/package.json'], ['lib-a'])
      expect(git('show', '--name-only', '--format=', 'HEAD')).toBe('libs/a/package.json')
    })

    it('stages again what was staged before', async () => {
      withNoteStaged()
      await createBatchCommit(repository.path, ['libs/a/package.json'], ['lib-a'])
      expect(git('diff', '--cached', '--name-only')).toBe('notes.md')
    })

    it('warns that it set paths aside and where they are recorded', async () => {
      withNoteStaged()
      expect(await printed()).toContain('Set aside 1 staged path(s) until the batch commit is made;')
    })

    it('puts back what an earlier run left set aside, and warns of it', async () => {
      withNoteStaged()
      setAsideStaged({ cwd: repository.path, keep: [] })
      expect({ printed: await printed(), staged: git('diff', '--cached', '--name-only') }).toEqual({
        printed: expect.stringContaining('Staged again what an earlier run left set aside: notes.md'),
        staged: 'notes.md',
      })
    })

    it('puts back what was set aside when the commit fails', async () => {
      withNoteStaged()
      git('config', 'commit.gpgsign', 'true')
      git('config', 'gpg.program', 'false')
      await failure()
      expect(git('diff', '--cached', '--name-only')).toBe('libs/a/package.json\nnotes.md')
    })

    it('reports both errors, the first one first, when the commit and the restore fail', async () => {
      withNoteStaged()
      // how: a signing program that takes the index lock and fails, so the commit fails and the restore meets the lock
      const signer = repository.write('sign.sh', '#!/bin/sh\ntouch "$(git rev-parse --git-dir)/index.lock"\nexit 1\n')
      chmodSync(signer, 0o755)
      git('config', 'commit.gpgsign', 'true')
      git('config', 'gpg.program', signer)
      expect((await failure())?.message).toMatch(/; then Could not put back the staged changes set aside: /)
    })

    it('fails when what was set aside cannot be put back after the commit', async () => {
      withNoteStaged()
      // how: a post-commit hook, which runs past noVerify, takes the index lock
      chmodSync(repository.write('.git/hooks/post-commit', '#!/bin/sh\ntouch "$(git rev-parse --git-dir)/index.lock"\n'), 0o755)
      expect((await failure())?.message).toMatch(/^Could not put back the staged changes set aside: /)
    })
  })
})
