/**
 * Git, as `hf push` and `hf watch` read a repository: each question a child with an argument
 * array, and an answer that is empty where Git has none, so a reader never needs to tell a failed
 * question from an empty answer. No question these commands ask has an empty answer when it succeeds.
 *
 * @module change-requests/git
 */

import { execFileSync } from 'node:child_process'

/** Asks Git a question and answers what it printed, its ends trimmed, or the empty text where Git failed. */
export type GitRead = (args: readonly string[]) => string

/** How much Git may print in answer, in bytes. */
const ANSWER_BUFFER = 1 << 26

/**
 * Git, asked from a directory.
 *
 * @param cwd - The directory, absolute
 * @returns Asks Git there
 *
 * @example The branch a working tree is on
 * ```typescript
 * const git = gitReader(process.cwd())
 * git(['symbolic-ref', '--quiet', '--short', 'HEAD']) // => 'feature/login', or '' on a detached head
 * ```
 */
export function gitReader(cwd: string): GitRead {
  return (args) => {
    try {
      return execFileSync('git', args, {
        cwd,
        encoding: 'utf8',
        maxBuffer: ANSWER_BUFFER,
        stdio: ['ignore', 'pipe', 'ignore'],
        windowsHide: true,
      }).trim()
    } catch {
      return ''
    }
  }
}

/**
 * The lines of an answer.
 *
 * @param answer - What Git printed
 * @returns Each line that holds something
 *
 * @example The remotes of a repository
 * ```typescript
 * linesOf('origin\r\nupstream') // => ['origin', 'upstream']
 * ```
 */
export function linesOf(answer: string): string[] {
  return answer.split(/\r?\n/).filter((line) => line !== '')
}

/**
 * The remote a branch is pushed to: `branch.<b>.pushRemote`, `remote.pushDefault`, then
 * `branch.<b>.remote`, which needs no remote-tracking ref, so a single-branch clone has one too.
 *
 * @param git - Asks the repository
 * @param branch - The branch's short name
 * @returns The remote's name, whole, or null where the branch has none
 *
 * @example A branch pushed with `-u`
 * ```typescript
 * pushRemoteOf(gitReader(process.cwd()), 'feature/login') // => 'origin'
 * ```
 */
export function pushRemoteOf(git: GitRead, branch: string): string | null {
  return git(['for-each-ref', '--format=%(push:remotename)', `refs/heads/${branch}`]) || null
}
