/**
 * Whether a push is one `hf push` opens a change request for: the current branch, to its own
 * name, on a configured remote or the branch's push remote. Anything else, or anything that
 * cannot be read, pushes as `git push` would and opens nothing.
 *
 * @module change-requests/target
 */

import type { GitRead } from './git'
import { linesOf } from './git'

/** A push a change request may be opened for. */
export interface PushTarget {
  /** The remote named on the command line, or null where Git chose it. */
  readonly remote: string | null
  /** The current branch, which is the branch pushed and its name on the remote. */
  readonly branch: string
}

/** The options of `git push` that push something else than the current branch, or nothing. */
const ELSEWHERE = ['dry-run', 'delete', 'tags', 'all', 'branches', 'mirror', 'prune', 'repo']

/** The options of `git push` whose value is the next argument. */
const VALUED = ['-o', '--push-option', '--receive-pack', '--exec']

/** The short options that push nothing, or delete: `-n` and `-d`, alone or in a bundle. */
const SHORT_ELSEWHERE = /[nd]/

/** The ways of `push.default` that push to the upstream's name. */
const TO_UPSTREAM = ['upstream', 'tracking']

/**
 * The positional arguments of `git push`, or null where an option pushes something else.
 *
 * @param args - The arguments passed to `git push`
 * @returns The repository and the refspecs, as written
 *
 * @example A push of one branch, and a push of every tag
 * ```typescript
 * positionalsOf(['-u', '-o', 'ci.skip', 'origin', 'main']) // => ['origin', 'main']
 * positionalsOf(['origin', '--tags']) // => null
 * ```
 */
export function positionalsOf(args: readonly string[]): string[] | null {
  const positionals: string[] = []
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] as string
    if (VALUED.includes(arg)) {
      index += 1
    } else if (arg.startsWith('--')) {
      if (ELSEWHERE.includes(arg.slice(2).split('=')[0] as string)) return null
    } else if (arg.startsWith('-') && arg.length > 1) {
      if (SHORT_ELSEWHERE.test(arg.slice(1))) return null
    } else {
      positionals.push(arg)
    }
  }
  return positionals
}

/**
 * Whether `push.default` sends the branch to an upstream of another name.
 *
 * @param git - Asks the repository
 * @param branch - The current branch
 * @returns True where the branch on the remote would not have the local name
 */
function toAnotherName(git: GitRead, branch: string): boolean {
  if (!TO_UPSTREAM.includes(git(['config', '--get', 'push.default']))) return false
  const upstream = git(['config', '--get', `branch.${branch}.merge`])
  return upstream !== '' && upstream !== `refs/heads/${branch}`
}

/**
 * The push a change request may be opened for, read from the arguments `git push` was given.
 *
 * @param args - The arguments passed to `git push`, without the flags of `hf push`
 * @param git - Asks the repository, after the push
 * @returns The remote named and the branch, or null where the push is of anything else
 *
 * @example A first push of a branch, and a push of a tag
 * ```typescript
 * const git = gitReader(process.cwd())
 * pushTarget(['-u', 'origin', 'feature/login'], git) // => { remote: 'origin', branch: 'feature/login' } on that branch
 * pushTarget(['origin', 'v1.0.0'], git) // => null
 * ```
 */
export function pushTarget(args: readonly string[], git: GitRead): PushTarget | null {
  const positionals = positionalsOf(args)
  if (positionals === null || positionals.length > 2) return null
  const [remote, refspec] = positionals
  const branch = git(['symbolic-ref', '--quiet', '--short', 'HEAD'])
  if (branch === '') return null
  if (remote !== undefined && !linesOf(git(['remote'])).includes(remote)) return null
  if (refspec !== undefined && refspec !== branch && refspec !== 'HEAD') return null
  return toAnotherName(git, branch) ? null : { remote: remote ?? null, branch }
}
