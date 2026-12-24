import { execFileSync } from 'node:child_process'
import { afterEach, beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { hasStagedChanges } from './stage'

const MANIFEST = 'ws/libs/a/package.json'

describe('hasStagedChanges in a real repository', () => {
  const dir = useTempDir({ prefix: 'hf-versioning-staged-' })

  /**
   * Runs Git in the repository.
   *
   * @param args - The arguments after `git`
   * @param cwd - Where Git runs, the repository root by default
   */
  const git = (args: readonly string[], cwd = dir.resolve('repo')): void => {
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  }

  // how: a repository whose workspace sits one directory below its root, with one commit, and a file beside the repository
  beforeEach(() => {
    jest.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    jest.stubEnv('GIT_CONFIG_GLOBAL', dir.write('global.gitconfig', ''))
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) jest.stubEnv(name, undefined)
    dir.write('outside.txt', 'outside\n')
    dir.write('repo/ws/libs/a/package.json', '{ "version": "1.0.0" }\n')
    dir.write('repo/ws/libs/a/CHANGELOG.md', '# Changelog\n')
    dir.write('repo/notes.md', 'a note\n')
    git(['init', '-q', '-b', 'main'])
    for (const [key, value] of [
      ['user.name', 'Spec'],
      ['user.email', 'spec@example.com'],
      ['commit.gpgsign', 'false'],
    ]) {
      git(['config', key as string, value as string])
    }
    git(['add', '-A'])
    git(['commit', '-q', '-m', 'chore: start'])
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  /**
   * Stages a change to a file of the repository.
   *
   * @param name - The file, from the repository root
   */
  const stageChange = (name: string): void => {
    dir.write(`repo/${name}`, 'changed\n')
    git(['add', name])
  }

  it('reads the whole index when no paths are named', () => {
    stageChange('notes.md')

    expect(hasStagedChanges({ cwd: dir.resolve('repo') })).toBe(true)
  })

  it('ignores a staged file it was not asked about', () => {
    stageChange('notes.md')

    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: [MANIFEST] })).toBe(false)
  })

  it('finds a staged change to a named path', () => {
    stageChange(MANIFEST)

    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: [MANIFEST] })).toBe(true)
  })

  it('answers false for an empty list while something is staged', () => {
    stageChange('notes.md')

    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: [] })).toBe(false)
  })

  it('counts a staged deletion of a named path', () => {
    git(['rm', '-q', MANIFEST])

    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: [MANIFEST] })).toBe(true)
  })

  it('counts a named path Git does not know as unchanged', () => {
    stageChange('notes.md')

    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: ['ws/libs/a/missing.json'] })).toBe(false)
  })

  it('covers what lies under a named directory', () => {
    stageChange(MANIFEST)

    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: ['ws/libs'] })).toBe(true)
  })

  it('answers true when a named path lies outside the repository, as Git cannot answer', () => {
    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: ['../outside.txt'] })).toBe(true)
  })

  it('names paths from a workspace below the repository root', () => {
    stageChange(MANIFEST)

    expect(hasStagedChanges({ cwd: dir.resolve('repo/ws'), files: ['libs/a/package.json'] })).toBe(true)
  })

  it('ignores a file staged above a workspace below the repository root', () => {
    stageChange('notes.md')

    expect(hasStagedChanges({ cwd: dir.resolve('repo/ws'), files: ['libs/a/package.json', 'libs/a/CHANGELOG.md'] })).toBe(false)
  })

  it('reads a backslash as a separator on Windows alone', () => {
    stageChange(MANIFEST)

    expect(hasStagedChanges({ cwd: dir.resolve('repo'), files: ['ws\\libs\\a\\package.json'] })).toBe(process.platform === 'win32')
  })
})
