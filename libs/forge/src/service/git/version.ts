import type { GitRunner } from './run'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

// note: The oldest Git Forge runs: the first to read GIT_CONFIG_GLOBAL, which points every child at an empty global configuration.
const FLOOR = [2, 32, 0] as const

const VERSION = /^git version (\d+)\.(\d+)\.(\d+)/

/**
 * Checks Git at boot: `--version` must answer within 5 s with `git version ` and three numbers of at least 2.32.0; whatever follows them,
 * such as Git for Windows' `.windows.1` or Apple's `(Apple Git-154)`, is ignored. The command's value is never printed back.
 *
 * @param runner - The instance's Git runner.
 * @returns The version, as its three numbers.
 *
 * @example Apple's Git passes on its three numbers
 * ```typescript
 * await checkGitVersion(git) // git version 2.39.5 (Apple Git-154) => '2.39.5'
 * ```
 */
export async function checkGitVersion(runner: Pick<GitRunner, 'run'>): Promise<string> {
  let output: string
  try {
    output = (await runner.run({ args: ['--version'], repository: null, timeoutMs: 5000, capBytes: 4096 })).stdout.toString('utf8')
  } catch (error) {
    if (error instanceof Error && error.message === 'git-timed-out') throw createError('git --version did not answer within 5 s')
    throw createError('git was not found: set FORGE_GIT or put git on the search path')
  }
  const match = VERSION.exec(output.split(/\r?\n/)[0] as string)
  if (match === null) throw createError('git --version did not answer with a version: set FORGE_GIT to Git 2.32.0 or later')
  const numbers = [Number(match[1]), Number(match[2]), Number(match[3])]
  const version = numbers.join('.')
  const index = numbers.findIndex((number, place) => number !== FLOOR[place])
  if (index !== -1 && (numbers[index] as number) < FLOOR[index]) throw createError(`git ${version} is older than 2.32.0, which Forge needs`)
  return version
}
