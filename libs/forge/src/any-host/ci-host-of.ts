import type { Capability } from '../capability'
import type { CiHost, CiHostOptions } from '../ci-host'
import { absent } from '../capability'
import { forgejoCiHostOf } from '../forgejo/ci-host'
import { githubCiHostOf } from '../github/ci-host'
import { gitlabCiHostOf } from '../gitlab/ci-host'

/**
 * Reads the CI host of a job on whichever of GitHub Actions, GitLab CI and Forgejo Actions it runs, by asking each adapter in turn:
 * Forgejo first, since a Forgejo job also sets GitHub's variables, then GitLab, then GitHub. Each adapter alone decides whether a job is
 * its own. One that claims the job and cannot read it, or turns it away, as GitHub's does a Gitea job, answers its own reason.
 *
 * @param variables - The job's environment variables, `process.env` in a step.
 * @param options - The files, and what else the adapters are given; each reads the members for its host and ignores the others.
 * @returns The host, or the reason there is none: `not a job of GitHub Actions, GitLab CI or Forgejo Actions` where no adapter claims it.
 * @throws {TypeError} `Invalid CI host options:` and one line per problem, before any host is asked.
 *
 * @example One script on any of the three hosts
 * ```typescript
 * import { appendFileSync, readFileSync } from 'node:fs'
 * import { ciHostOf } from '@hyperfrontend/forge/any-host'
 *
 * const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
 * const { value: ci, reason } = ciHostOf(process.env, { files })
 *
 * if (ci === null) {
 *   console.log(reason) // => 'not a job of GitHub Actions, GitLab CI or Forgejo Actions'
 * } else {
 *   console.log(ci.log.group('Coverage', ['lines 93.4%', 'branches 88.1%']).join('\n'))
 *   if (ci.summary === null) console.log('this host shows no summary')
 *   else ci.summary('| lines | 93.4% |\n')
 * }
 * ```
 */
export function ciHostOf(variables: Readonly<Record<string, string | undefined>>, options: CiHostOptions): Capability<CiHost> {
  return (
    forgejoCiHostOf(variables, options) ??
    gitlabCiHostOf(variables, options) ??
    githubCiHostOf(variables, options) ??
    absent('not a job of GitHub Actions, GitLab CI or Forgejo Actions')
  )
}
