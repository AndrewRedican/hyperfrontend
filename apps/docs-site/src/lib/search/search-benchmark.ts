/**
 * @module search-benchmark
 *
 * The queries site search is judged by, each with the destinations a reader
 * typing it should reach and how far down they may appear.
 *
 * Every expected destination was checked by hand against the generated
 * corpus, not read back from the engine: a library is expected where its
 * own keywords or README name the concept, a guide where its keywords do.
 * A query whose concept no page covers expects no results, so an empty
 * answer is the correct one and a stray match is the failure.
 */

/** What a benchmark query exercises. */
export type SearchBenchmarkCategory = 'reported' | 'symbol' | 'package-name' | 'abbreviation' | 'task' | 'unsupported'

/**
 * One benchmark query and what it should find.
 */
export interface SearchBenchmarkCase {
  /** What the reader types */
  query: string
  /** What the query exercises */
  category: SearchBenchmarkCategory
  /** What the reader wants, in a few words */
  intent: string
  /**
   * Acceptable destinations, as result hrefs. A case passes when any one of
   * them ranks within {@link SearchBenchmarkCase.within}; an empty list
   * means the query must return nothing at all.
   */
  expected: readonly string[]
  /** The worst one-based rank that still passes */
  within: number
}

/**
 * The benchmark. The `reported` cases are the queries the baseline review
 * measured; the rest widen it to exact symbols, full package names,
 * abbreviations, multi-word tasks and concepts the site does not cover.
 */
export const SEARCH_BENCHMARK: readonly SearchBenchmarkCase[] = [
  {
    query: 'changelog',
    category: 'reported',
    intent: 'the package that writes and parses changelogs',
    expected: ['/docs/libraries/versioning/'],
    within: 3,
  },
  {
    query: 'logger',
    category: 'reported',
    intent: 'the logging package',
    expected: ['/docs/libraries/logging/'],
    within: 3,
  },
  {
    query: 'release',
    category: 'reported',
    intent: 'release automation',
    expected: ['/docs/libraries/versioning/', '/docs/guides/release-libraries-from-their-commits/'],
    within: 3,
  },
  {
    query: 'git',
    category: 'reported',
    intent: 'the package that talks to git hosts',
    expected: ['/docs/libraries/forge/'],
    within: 3,
  },
  {
    query: 'session',
    category: 'reported',
    intent: 'sign-in sessions on a server',
    expected: ['/docs/libraries/server/', '/docs/libraries/server/identity/'],
    within: 5,
  },
  {
    query: 'retry',
    category: 'reported',
    intent: 'retrying failed work',
    expected: [
      '/docs/libraries/state-machine/',
      '/docs/guides/run-background-jobs-from-a-queue/',
      '/docs/guides/run-async-jobs-one-at-a-time/',
      '/docs/guides/track-an-async-task-without-loading-flags/',
    ],
    within: 3,
  },
  {
    query: 'nx',
    category: 'reported',
    intent: 'the Nx plugin',
    expected: ['/docs/libraries/features/nx/generators/', '/docs/libraries/features/nx/executors/'],
    within: 5,
  },
  {
    query: 'react',
    category: 'reported',
    intent: 'React support: the linter rules and framework detection are what exist',
    expected: ['/docs/libraries/linter/rules/#react-rules', '/docs/libraries/project-scope/tech/frontend/#api-reactDetector'],
    within: 5,
  },
  {
    query: 'vue',
    category: 'reported',
    intent: 'Vue support: framework detection is what exists',
    expected: ['/docs/libraries/project-scope/tech/frontend/#api-vueDetector'],
    within: 3,
  },
  {
    query: 'csp',
    category: 'reported',
    intent: 'sending a Content-Security-Policy header',
    expected: ['/docs/guides/serve-a-built-site-with-security-headers/'],
    within: 3,
  },
  {
    query: 'debounce',
    category: 'unsupported',
    intent: 'a debounce helper, which function-utils says it does not provide',
    expected: [],
    within: 0,
  },
  {
    query: 'createBroker',
    category: 'symbol',
    intent: 'the createBroker function',
    expected: ['/docs/libraries/nexus/#api-createBroker'],
    within: 1,
  },
  {
    query: 'createlogger',
    category: 'symbol',
    intent: 'createLogger, typed in lower case',
    expected: ['/docs/libraries/logging/#api-createLogger', '/docs/libraries/nexus/#api-createLogger'],
    within: 2,
  },
  {
    query: 'RetryPolicy',
    category: 'symbol',
    intent: 'the server retry policy type',
    expected: ['/docs/libraries/server/#api-RetryPolicy'],
    within: 1,
  },
  {
    query: 'retry policy',
    category: 'symbol',
    intent: 'RetryPolicy, typed as two words',
    expected: ['/docs/libraries/server/#api-RetryPolicy'],
    within: 3,
  },
  {
    query: '@hyperfrontend/network-protocol',
    category: 'package-name',
    intent: 'the package by its npm name',
    expected: ['/docs/libraries/network-protocol/'],
    within: 1,
  },
  {
    query: '@hyperfrontend/features/nx/generators',
    category: 'package-name',
    intent: 'an entry point by its import path',
    expected: ['/docs/libraries/features/nx/generators/'],
    within: 1,
  },
  {
    query: 'string-utils',
    category: 'package-name',
    intent: 'the package by its unscoped name',
    expected: ['/docs/libraries/utils/string/'],
    within: 1,
  },
  {
    query: 'mfe',
    category: 'abbreviation',
    intent: 'microfrontends',
    expected: ['/docs/libraries/features/'],
    within: 3,
  },
  {
    query: 'oidc',
    category: 'abbreviation',
    intent: 'OpenID Connect sign-in',
    expected: ['/docs/guides/sign-people-in-with-an-openid-connect-provider/', '/docs/libraries/server/'],
    within: 3,
  },
  {
    query: 'vfs',
    category: 'abbreviation',
    intent: 'a virtual file system',
    expected: ['/docs/libraries/project-scope/'],
    within: 3,
  },
  {
    query: 'encrypt a string with a password',
    category: 'task',
    intent: 'the guide of that name',
    expected: ['/docs/guides/encrypt-a-string-with-a-password/'],
    within: 1,
  },
  {
    query: 'run background jobs',
    category: 'task',
    intent: 'a job queue',
    expected: ['/docs/guides/run-background-jobs-from-a-queue/'],
    within: 3,
  },
  {
    query: 'security headers',
    category: 'task',
    intent: 'serving a site with security headers',
    expected: ['/docs/guides/serve-a-built-site-with-security-headers/'],
    within: 3,
  },
  {
    query: 'publish release notes',
    category: 'task',
    intent: 'release notes from a changelog',
    expected: ['/docs/guides/publish-release-notes-from-your-changelog/'],
    within: 3,
  },
  {
    query: 'self host git',
    category: 'task',
    intent: 'hosting repositories on your own server',
    expected: ['/docs/guides/host-your-git-repositories-on-your-own-server/'],
    within: 3,
  },
  {
    query: 'kubernetes',
    category: 'task',
    intent: 'running a service under an orchestrator, which the supervisor guide covers by keyword',
    expected: ['/docs/guides/run-a-node-service-under-a-supervisor-and-a-proxy/'],
    within: 1,
  },
  {
    query: 'i18n',
    category: 'unsupported',
    intent: 'a concept no page covers',
    expected: [],
    within: 0,
  },
  {
    query: 'graphql',
    category: 'unsupported',
    intent: 'a concept no page covers',
    expected: [],
    within: 0,
  },
]
