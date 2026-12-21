import type { TempDir } from '@hyperfrontend/testing/fs'
import { execFileSync } from 'node:child_process'
import { after as afterAll } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { changedFromHead } from './changed-from-head'

const repositories: TempDir[] = []
afterAll(() => repositories.forEach((repository) => repository.remove()))

/** The changelog the release commit wrote. */
const CHANGELOG = '# Changelog\n\n## 0.1.0 - 2026-12-20\n\n### Features\n\n- format byte counts\n'

/**
 * Runs git in a repository, as a fixed identity.
 *
 * @param repository - Where git runs
 * @param args - The git arguments
 */
function git(repository: TempDir, ...args: string[]): void {
  execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@localhost', ...args], { cwd: repository.path })
}

/**
 * A branch that carries its release commit: the library's manifest at 0.1.0 and its changelog, committed.
 *
 * @returns The repository
 */
function releasedBranch(): TempDir {
  const repository = createTempDir({
    prefix: 'changed-from-head-',
    tree: {
      '.gitignore': 'dist\n',
      'libs/bytes/package.json': '{ "name": "bytes", "version": "0.1.0" }\n',
      'libs/bytes/CHANGELOG.md': CHANGELOG,
    },
  })
  repositories.push(repository)
  git(repository, 'init', '-q')
  git(repository, 'add', '-A')
  git(repository, 'commit', '-q', '-m', 'chore: update versions for bytes')
  return repository
}

/** The files a version run of the library writes. */
const RELEASE_FILES = ['libs/bytes/package.json', 'libs/bytes/CHANGELOG.md']

describe('changedFromHead', () => {
  it('answers false for files written back as the last commit holds them', () => {
    const repository = releasedBranch()
    repository.write('libs/bytes/CHANGELOG.md', CHANGELOG)
    expect(changedFromHead(repository.path, RELEASE_FILES)).toBe(false)
  })

  it('answers true for a file rewritten with new content', () => {
    const repository = releasedBranch()
    repository.write('libs/bytes/CHANGELOG.md', `${CHANGELOG}\n### Bug Fixes\n\n- round down\n`)
    expect(changedFromHead(repository.path, RELEASE_FILES)).toBe(true)
  })

  it('answers true for a change that is staged', () => {
    const repository = releasedBranch()
    repository.write('libs/bytes/package.json', '{ "name": "bytes", "version": "0.2.0" }\n')
    git(repository, 'add', 'libs/bytes/package.json')
    expect(changedFromHead(repository.path, RELEASE_FILES)).toBe(true)
  })

  it('answers true for a new file git does not track yet', () => {
    const repository = releasedBranch()
    repository.write('libs/other/CHANGELOG.md', '# Changelog\n')
    expect(changedFromHead(repository.path, ['libs/other/CHANGELOG.md'])).toBe(true)
  })

  it('answers false for a file git ignores', () => {
    const repository = releasedBranch()
    repository.write('dist/bytes.js', 'export {}\n')
    expect(changedFromHead(repository.path, ['dist/bytes.js'])).toBe(false)
  })

  it('reads only the files it is given', () => {
    const repository = releasedBranch()
    repository.write('notes.md', 'elsewhere\n')
    expect(changedFromHead(repository.path, RELEASE_FILES)).toBe(false)
  })

  it('answers false for no files, whatever else the tree holds', () => {
    const repository = releasedBranch()
    repository.write('notes.md', 'elsewhere\n')
    expect(changedFromHead(repository.path, [])).toBe(false)
  })
})
