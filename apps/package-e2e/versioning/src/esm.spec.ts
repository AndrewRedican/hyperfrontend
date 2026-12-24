/**
 * ESM (ES Modules) E2E tests for `@hyperfrontend/versioning`.
 *
 * The packed tarball is installed into a consumer outside the workspace and every test runs under plain Node
 * with no loader hooks, so the entries resolve and behave as a consumer's `import` sees them.
 */

import { dirname } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { usePackedConsumer } from '@hyperfrontend/testing/consumer'

const consumer = usePackedConsumer({ tarball: process.env.HF_E2E_TARBALL })

describe('@hyperfrontend/versioning ESM', () => {
  it('imports every export entry', () => {
    expect(consumer.entries('import').filter((entry) => !entry.ok)).toEqual([])
  })

  it('exposes the documented surface of the main entry', () => {
    const surface = consumer.run(async () => {
      const entry = await import('@hyperfrontend/versioning')
      return Object.fromEntries(Object.keys(entry).map((name) => [name, typeof (entry as Record<string, unknown>)[name]]))
    })
    expect(surface).toEqual(
      expect.objectContaining({
        parseChangelog: 'function',
        serializeChangelog: 'function',
        createChangelog: 'function',
        createEmptyChangelog: 'function',
        parseConventionalCommit: 'function',
        isConventionalCommit: 'function',
        parseVersion: 'function',
        increment: 'function',
        compare: 'function',
        satisfies: 'function',
        format: 'function',
        createConventionalFlow: 'function',
        createMinimalFlow: 'function',
        executeFlow: 'function',
        createStep: 'function',
        createWorkspaceConfig: 'function',
        createWorkspace: 'function',
        createProject: 'function',
        createGitClient: 'function',
        createNpmRegistry: 'function',
        createRegistry: 'function',
        DEFAULT_GIT_CLIENT_CONFIG: 'object',
      })
    )
  })

  it('parses and formats a version string', () => {
    const formatted = consumer.run(async () => {
      const { format, parseVersion } = await import('@hyperfrontend/versioning')
      const result = parseVersion('1.2.3')
      return [result.success, result.version ? format(result.version) : undefined]
    })
    expect(formatted).toEqual([true, '1.2.3'])
  })

  it('increments the minor version', () => {
    const bumped = consumer.run(async () => {
      const { format, increment, parseVersion } = await import('@hyperfrontend/versioning')
      const result = parseVersion('1.0.0')
      return result.version ? format(increment(result.version, 'minor')) : undefined
    })
    expect(bumped).toBe('1.1.0')
  })

  it('orders two versions through compare', () => {
    const order = consumer.run(async () => {
      const { compare, parseVersion } = await import('@hyperfrontend/versioning')
      const one = parseVersion('1.2.3').version
      const two = parseVersion('2.0.0').version
      return one && two ? compare(one, two) : undefined
    })
    expect(order).toBe(-1)
  })

  it('parses a conventional commit header into type, scope and subject', () => {
    const commit = consumer.run(async () => {
      const { parseConventionalCommit } = await import('@hyperfrontend/versioning')
      const commit = parseConventionalCommit('feat(lib-x): add a thing')
      return { type: commit.type, scope: commit.scope, subject: commit.subject }
    })
    expect(commit).toEqual({
      type: 'feat',
      scope: ['lib-x'],
      subject: 'add a thing',
    })
  })

  it('recognises a conventional commit message', () => {
    const conventional = consumer.run(async () => {
      const { isConventionalCommit } = await import('@hyperfrontend/versioning')
      return [isConventionalCommit('feat: add new feature'), isConventionalCommit('added a feature')]
    })
    expect(conventional).toEqual([true, false])
  })

  it('parses a changelog into its entries', () => {
    const entries = consumer.run(async () => {
      const { parseChangelog } = await import('@hyperfrontend/versioning')
      const changelog = '# Changelog\n\n## 1.0.0 - 2024-01-15\n\n### Added\n\n- Initial release\n'
      return parseChangelog(changelog).entries.length
    })
    expect(entries).toBe(1)
  })

  it('limits the staged check to the paths it is given', () => {
    const repository = dirname(consumer.write('repository/release.json', '{ "version": "1.0.0" }\n'))
    const answers = consumer.run(
      async (cwd) => {
        const { execFileSync } = await import('node:child_process')
        const { writeFileSync } = await import('node:fs')
        const { join } = await import('node:path')
        const { createGitClient } = await import('@hyperfrontend/versioning')
        const git = (args: string[]) =>
          execFileSync('git', ['-c', 'user.name=E2E', '-c', 'user.email=e2e@example.com', '-c', 'commit.gpgsign=false', ...args], {
            cwd,
            stdio: 'ignore',
          })
        git(['init', '-q'])
        writeFileSync(join(cwd, 'notes.md'), 'a note\n')
        git(['add', '-A'])
        git(['commit', '-q', '-m', 'chore: start'])
        writeFileSync(join(cwd, 'notes.md'), 'a staged note\n')
        git(['add', 'notes.md'])
        const client = createGitClient({ cwd })
        return { named: client.hasStagedChanges(['release.json']), empty: client.hasStagedChanges([]), whole: client.hasStagedChanges() }
      },
      { args: repository }
    )
    expect(answers).toEqual({ named: false, empty: false, whole: true })
  })

  it('commits the kept files alone and stages again what else was staged', () => {
    const repository = dirname(consumer.write('aside/release.json', '{ "version": "1.0.0" }\n'))
    const outcome = consumer.run(
      async (cwd) => {
        const { execFileSync } = await import('node:child_process')
        const { writeFileSync } = await import('node:fs')
        const { join } = await import('node:path')
        const { createGitClient } = await import('@hyperfrontend/versioning')
        const git = (args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
        git(['init', '-q'])
        writeFileSync(join(cwd, 'notes.md'), 'a note\n')
        git(['add', '-A'])
        git(['commit', '-q', '-m', 'chore: start'])
        writeFileSync(join(cwd, 'notes.md'), 'a staged note\n')
        git(['add', 'notes.md'])
        writeFileSync(join(cwd, 'release.json'), '{ "version": "1.1.0" }\n')
        const client = createGitClient({ cwd })
        const aside = client.setAsideStaged({ keep: ['release.json'] })
        try {
          client.stage(['release.json'])
          client.createCommit('chore(lib-a): release version 1.1.0')
        } finally {
          aside.restore()
        }
        return { committed: git(['show', '--name-only', '--format=', 'HEAD']), staged: git(['diff', '--cached', '--name-only']) }
      },
      {
        args: repository,
        env: {
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_CONFIG_GLOBAL: consumer.write('aside.gitconfig', '[commit]\n\tgpgsign = false\n'),
          GIT_AUTHOR_NAME: 'E2E',
          GIT_AUTHOR_EMAIL: 'e2e@example.com',
          GIT_COMMITTER_NAME: 'E2E',
          GIT_COMMITTER_EMAIL: 'e2e@example.com',
        },
      }
    )
    expect(outcome).toEqual({ committed: 'release.json', staged: 'notes.md' })
  })

  it('serialises a parsed changelog back to the same text', () => {
    const fixpoint = consumer.run(async () => {
      const { parseChangelog, serializeChangelog } = await import('@hyperfrontend/versioning')
      const changelog = '# Changelog\n\n## 1.0.0 - 2024-01-15\n\n### Added\n\n- Initial release\n'
      return serializeChangelog(parseChangelog(changelog)) === changelog
    })
    expect(fixpoint).toBe(true)
  })
})
