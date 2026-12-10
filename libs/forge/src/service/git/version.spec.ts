import { describe, expect, it } from '@hyperfrontend/testing'
import { checkGitVersion } from './version'

/**
 * Builds a runner whose `--version` answers a text, or fails.
 *
 * @param answer - The text, or the error the call rejects with.
 * @returns The runner.
 */
function answering(answer: string | Error): Parameters<typeof checkGitVersion>[0] {
  return {
    run: async () => {
      if (answer instanceof Error) throw answer
      return { code: 0, stdout: Buffer.from(answer), truncated: false, stderr: '' }
    },
  }
}

describe('checkGitVersion', () => {
  it.each([
    ['git version 2.32.0\n', '2.32.0'],
    ['git version 2.52.0\n', '2.52.0'],
    ['git version 3.0.0\n', '3.0.0'],
    ['git version 2.47.1.windows.1\n', '2.47.1'],
    ['git version 2.39.5 (Apple Git-154)\n', '2.39.5'],
  ])('passes %j', async (output, version) => {
    expect(await checkGitVersion(answering(output))).toBe(version)
  })

  it.each([
    ['git version 2.31.9\n', 'git 2.31.9 is older than 2.32.0, which Forge needs'],
    ['git version 1.99.0\n', 'git 1.99.0 is older than 2.32.0, which Forge needs'],
  ])('refuses %j', async (output, message) => {
    await expect(checkGitVersion(answering(output))).rejects.toThrow(message)
  })

  it('refuses an answer that is no version', async () => {
    await expect(checkGitVersion(answering('hello\n'))).rejects.toThrow('git --version did not answer with a version')
  })

  it('says a silent Git did not answer within 5 s', async () => {
    await expect(checkGitVersion(answering(new Error('git-timed-out')))).rejects.toThrow('git --version did not answer within 5 s')
  })

  it('says a Git that cannot be spawned was not found', async () => {
    await expect(checkGitVersion(answering(Object.assign(new Error('spawn git ENOENT'), { code: 'ENOENT' })))).rejects.toThrow(
      'git was not found: set FORGE_GIT or put git on the search path'
    )
  })
})
