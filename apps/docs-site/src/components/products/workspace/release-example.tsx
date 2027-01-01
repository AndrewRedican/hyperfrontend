import { H2 } from '@/components/heading-with-anchor'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { getSemverBump } from '@hyperfrontend/versioning/commits/models'
import { parseConventionalCommit } from '@hyperfrontend/versioning/commits/parse'
import { format } from '@hyperfrontend/versioning/semver/format'
import { increment } from '@hyperfrontend/versioning/semver/increment'
import { parseVersion } from '@hyperfrontend/versioning/semver/parse'
import { EXAMPLE_COMMITS, EXAMPLE_VERSION, guideRoute } from './workspace-content'

/** What one commit releases, as the library reads it. */
export interface ReleaseRow {
  /** The commit header, as written */
  commit: string
  /** The bump it asks for */
  bump: 'major' | 'minor' | 'patch' | 'none'
  /** The version it releases from {@link EXAMPLE_VERSION}, or null when it releases nothing */
  version: string | null
}

/**
 * What each example commit releases, worked out by the same functions the
 * version flow calls, when the page is built. The table cannot drift from
 * the library, because the library draws it.
 *
 * @param commits - Commit headers
 * @param from - The version they release from
 * @returns One row per commit
 * @example
 * ```typescript
 * releaseRows(['feat(api)!: drop v1'], '2.4.1') // [{ commit: 'feat(api)!: drop v1', bump: 'major', version: '3.0.0' }]
 * ```
 */
export function releaseRows(commits: readonly string[], from: string): ReleaseRow[] {
  const parsed = parseVersion(from)
  if (!parsed.success || !parsed.version) throw createError(`The release example starts from ${from}, which is not a version`)
  const start = parsed.version
  return commits.map((commit) => {
    const read = parseConventionalCommit(commit)
    const bump = getSemverBump(read.type, read.breaking)
    return { commit, bump, version: bump === 'none' ? null : format(increment(start, bump)) }
  })
}

/**
 * The release step, shown happening: four commit headers and what each
 * releases, drawn by `@hyperfrontend/versioning` at build time. It is the
 * page's annotated example, the Workspace counterpart of reading real
 * output rather than a claim about it.
 *
 * @returns The section
 */
export function ReleaseExample() {
  const rows = releaseRows(EXAMPLE_COMMITS, EXAMPLE_VERSION)
  return (
    <section aria-labelledby="workspace-release" className="border-t border-slate-200 dark:border-slate-800">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <H2 id="workspace-release" className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          The commit is the release note
        </H2>
        <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-16">
          <div className="min-w-0 lg:col-span-5">
            <p className="leading-relaxed text-slate-600 dark:text-slate-300">
              A fix releases a patch, a feature a minor, and a breaking change a major; documentation releases nothing. The version flow
              writes each commit into the changelog under the version it released, so there is no release file to keep by hand.
            </p>
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              The parsing is{' '}
              <a
                href="/docs/libraries/versioning/"
                className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
              >
                @hyperfrontend/versioning
              </a>
              , usable on its own.{' '}
              <a
                href={guideRoute('release-libraries-from-their-commits')}
                className="font-medium text-slate-700 underline-offset-4 hover:underline dark:text-slate-200"
              >
                Release libraries from their commits
              </a>
            </p>
          </div>
          <div className="min-w-0 lg:col-span-7">
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
              <table className="w-full text-left text-sm">
                <caption className="px-5 pt-4 pb-2 text-left text-xs text-slate-500 dark:text-slate-400">
                  From {EXAMPLE_VERSION}, worked out by the library when this page was built
                </caption>
                <thead>
                  <tr className="border-b border-slate-200 text-xs tracking-wider text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                    <th scope="col" className="px-5 py-2.5 font-semibold">
                      Commit
                    </th>
                    <th scope="col" className="px-5 py-2.5 text-right font-semibold">
                      Releases
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.commit} className="border-b border-slate-100 last:border-0 dark:border-slate-800/70">
                      <td className="px-5 py-3 font-mono text-[0.8rem] text-slate-800 dark:text-slate-200">{row.commit}</td>
                      <td className="px-5 py-3 text-right font-mono text-[0.8rem] whitespace-nowrap">
                        {row.version === null ? (
                          <span className="text-slate-400">nothing</span>
                        ) : (
                          <>
                            <span className={row.bump === 'major' ? 'wp-bump-major' : 'wp-ink'}>{row.bump}</span>
                            <span className="text-slate-400" aria-hidden="true">
                              {' → '}
                            </span>
                            <span className="sr-only">, </span>
                            <span className="font-semibold text-slate-900 dark:text-white">{row.version}</span>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
