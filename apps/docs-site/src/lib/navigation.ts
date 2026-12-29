import { ecosystemRank } from './ecosystem'

/**
 * Navigation item for the docs site sidebar.
 */
export interface NavItem {
  /** Display title - package slug without `@hyperfrontend/` prefix */
  slug: string
  /** Full package name for reference */
  packageName?: string
  /** Link href */
  href?: string
  /** Nested navigation items */
  children?: NavItem[]
}

/** Kind of icon a navigation entry shows: a published package, an architecture document, or a submodule. */
export type NavIconKind = 'package' | 'architecture' | 'submodule'

/**
 * Classify a navigation entry for icon display. A node is a `package` when it
 * carries a `packageName`, an `architecture` document when it is the reserved
 * `architecture` entry inside a package's subtree, a `submodule` for any other
 * node inside a package's subtree, and otherwise a grouping/section entry (no
 * icon).
 *
 * The `architecture` slug is reserved: each library's ARCHITECTURE.md is
 * published at `/docs/libraries/<lib>/architecture`, so a real entrypoint can
 * never occupy that route. Architecture pages are prose about the design, not
 * importable endpoints, and get a distinct icon so they are not mistaken for
 * one.
 *
 * Depth alone is not enough: top-level entries include sections like
 * `Getting Started` and `Libraries`, and utility packages sit two levels deep.
 *
 * @param item - The navigation item to classify.
 * @param insidePackage - Whether an ancestor of this item is a package.
 * @returns The icon kind, or `null` for grouping/section entries.
 */
export function getNavIconKind(item: NavItem, insidePackage: boolean): NavIconKind | null {
  if (item.packageName) return 'package'
  if (insidePackage && item.slug === 'architecture') return 'architecture'
  if (insidePackage) return 'submodule'
  return null
}

/**
 * Order package entries the way the library index orders the ecosystem.
 *
 * The index is the site's one statement of which package a reader should
 * meet first, and the navigation is a list of the same packages, so it
 * reads the same statement rather than keeping an order of its own: the
 * flagship first, then the messaging layer it runs on, the tooling, the
 * primitives, the standalone libraries, and the single-purpose utilities.
 * The index draws that as levels and columns; the navigation flattens it,
 * level by level and then in each level's own order, which is the order a
 * reader exploring the packages is best served meeting them in.
 *
 * @param items - Package entries in any order
 * @returns The same entries, flagship first
 */
function byEcosystemRank(items: NavItem[]): NavItem[] {
  return [...items].sort((a, b) => ecosystemRank(a.packageName ?? '') - ecosystemRank(b.packageName ?? ''))
}

/**
 * Core library navigation items.
 * Written alphabetically; presented in ecosystem order by {@link byEcosystemRank}.
 */
const coreLibraries: NavItem[] = [
  {
    slug: 'builder',
    packageName: '@hyperfrontend/builder',
    href: '/docs/libraries/builder',
    children: [
      { slug: 'architecture', href: '/docs/libraries/builder/architecture' },
      {
        slug: 'bin',
        href: '/docs/libraries/builder/bin',
        children: [
          {
            slug: 'native',
            href: '/docs/libraries/builder/bin/native',
            children: [{ slug: 'worker', href: '/docs/libraries/builder/bin/native/worker' }],
          },
          { slug: 'script', href: '/docs/libraries/builder/bin/script' },
        ],
      },
      {
        slug: 'bundle',
        href: '/docs/libraries/builder/bundle',
        children: [
          { slug: 'declarations', href: '/docs/libraries/builder/bundle/declarations' },
          { slug: 'dedupe', href: '/docs/libraries/builder/bundle/dedupe' },
          {
            slug: 'dependencies',
            href: '/docs/libraries/builder/bundle/dependencies',
            children: [{ slug: 'worker', href: '/docs/libraries/builder/bundle/dependencies/worker' }],
          },
          { slug: 'entries', href: '/docs/libraries/builder/bundle/entries' },
          { slug: 'externals', href: '/docs/libraries/builder/bundle/externals' },
          {
            slug: 'rollup',
            href: '/docs/libraries/builder/bundle/rollup',
            children: [{ slug: 'worker', href: '/docs/libraries/builder/bundle/rollup/worker' }],
          },
        ],
      },
      { slug: 'memory', href: '/docs/libraries/builder/memory' },
      { slug: 'models', href: '/docs/libraries/builder/models' },
      {
        slug: 'package',
        href: '/docs/libraries/builder/package',
        children: [
          { slug: 'assets', href: '/docs/libraries/builder/package/assets' },
          { slug: 'json', href: '/docs/libraries/builder/package/json' },
          { slug: 'licenses', href: '/docs/libraries/builder/package/licenses' },
        ],
      },
      { slug: 'presets', href: '/docs/libraries/builder/presets' },
    ],
  },
  {
    slug: 'cryptography',
    packageName: '@hyperfrontend/cryptography',
    href: '/docs/libraries/cryptography',
    children: [
      { slug: 'browser', href: '/docs/libraries/cryptography/browser' },
      { slug: 'common', href: '/docs/libraries/cryptography/common' },
      { slug: 'node', href: '/docs/libraries/cryptography/node' },
    ],
  },
  {
    slug: 'features',
    packageName: '@hyperfrontend/features',
    href: '/docs/libraries/features',
    children: [
      { slug: 'architecture', href: '/docs/libraries/features/architecture' },
      { slug: 'host', href: '/docs/libraries/features/host' },
      { slug: 'hostee', href: '/docs/libraries/features/hostee' },
      { slug: 'cli', href: '/docs/libraries/features/cli' },
      { slug: 'server', href: '/docs/libraries/features/server' },
      { slug: 'generators', href: '/docs/libraries/features/generators' },
      {
        slug: 'nx',
        children: [
          {
            slug: 'generators',
            href: '/docs/libraries/features/nx/generators',
            children: [
              { slug: 'feature', href: '/docs/libraries/features/nx/generators/feature' },
              { slug: 'init', href: '/docs/libraries/features/nx/generators/init' },
            ],
          },
          {
            slug: 'executors',
            href: '/docs/libraries/features/nx/executors',
            children: [
              { slug: 'build', href: '/docs/libraries/features/nx/executors/build' },
              { slug: 'serve', href: '/docs/libraries/features/nx/executors/serve' },
            ],
          },
        ],
      },
    ],
  },
  {
    slug: 'network-protocol',
    packageName: '@hyperfrontend/network-protocol',
    href: '/docs/libraries/network-protocol',
    children: [
      { slug: 'architecture', href: '/docs/libraries/network-protocol/architecture' },
      { slug: 'channel', href: '/docs/libraries/network-protocol/channel' },
      { slug: 'data', href: '/docs/libraries/network-protocol/data' },
      { slug: 'packet', href: '/docs/libraries/network-protocol/packet' },
      { slug: 'receiver', href: '/docs/libraries/network-protocol/receiver' },
      { slug: 'sender', href: '/docs/libraries/network-protocol/sender' },
      { slug: 'v3', href: '/docs/libraries/network-protocol/v3' },
      { slug: 'v4', href: '/docs/libraries/network-protocol/v4' },
      { slug: 'queue', href: '/docs/libraries/network-protocol/queue' },
      { slug: 'routing', href: '/docs/libraries/network-protocol/routing' },
      { slug: 'security', href: '/docs/libraries/network-protocol/security' },
      { slug: 'topic', href: '/docs/libraries/network-protocol/topic' },
      {
        slug: 'browser',
        href: '/docs/libraries/network-protocol/browser',
        children: [
          { slug: 'channel', href: '/docs/libraries/network-protocol/browser/channel' },
          { slug: 'data', href: '/docs/libraries/network-protocol/browser/data' },
          { slug: 'packet', href: '/docs/libraries/network-protocol/browser/packet' },
          { slug: 'receiver', href: '/docs/libraries/network-protocol/browser/receiver' },
          { slug: 'sender', href: '/docs/libraries/network-protocol/browser/sender' },
          { slug: 'v3', href: '/docs/libraries/network-protocol/browser/v3' },
          { slug: 'v4', href: '/docs/libraries/network-protocol/browser/v4' },
        ],
      },
      {
        slug: 'node',
        href: '/docs/libraries/network-protocol/node',
        children: [
          { slug: 'channel', href: '/docs/libraries/network-protocol/node/channel' },
          { slug: 'data', href: '/docs/libraries/network-protocol/node/data' },
          { slug: 'packet', href: '/docs/libraries/network-protocol/node/packet' },
          { slug: 'receiver', href: '/docs/libraries/network-protocol/node/receiver' },
          { slug: 'sender', href: '/docs/libraries/network-protocol/node/sender' },
          { slug: 'v3', href: '/docs/libraries/network-protocol/node/v3' },
          { slug: 'v4', href: '/docs/libraries/network-protocol/node/v4' },
        ],
      },
    ],
  },
  {
    slug: 'nexus',
    packageName: '@hyperfrontend/nexus',
    href: '/docs/libraries/nexus',
    children: [{ slug: 'architecture', href: '/docs/libraries/nexus/architecture' }],
  },
  {
    slug: 'server',
    packageName: '@hyperfrontend/server',
    href: '/docs/libraries/server',
    children: [
      { slug: 'architecture', href: '/docs/libraries/server/architecture' },
      { slug: 'environment', href: '/docs/libraries/server/environment' },
      { slug: 'forward', href: '/docs/libraries/server/forward' },
      { slug: 'identity', href: '/docs/libraries/server/identity' },
      { slug: 'lines', href: '/docs/libraries/server/lines' },
      { slug: 'manifest', href: '/docs/libraries/server/manifest' },
      { slug: 'policy', href: '/docs/libraries/server/policy' },
      { slug: 'shield', href: '/docs/libraries/server/shield' },
      {
        slug: 'store',
        href: '/docs/libraries/server/store',
        children: [{ slug: 'sqlite', href: '/docs/libraries/server/store/sqlite' }],
      },
    ],
  },
  {
    slug: 'testing',
    packageName: '@hyperfrontend/testing',
    href: '/docs/libraries/testing',
    children: [
      { slug: 'architecture', href: '/docs/libraries/testing/architecture' },
      { slug: 'browser', href: '/docs/libraries/testing/browser' },
      { slug: 'consumer', href: '/docs/libraries/testing/consumer' },
      { slug: 'coverage', href: '/docs/libraries/testing/coverage' },
      { slug: 'dom', href: '/docs/libraries/testing/dom' },
      { slug: 'fs', href: '/docs/libraries/testing/fs' },
      { slug: 'hooks', href: '/docs/libraries/testing/hooks' },
      { slug: 'process', href: '/docs/libraries/testing/process' },
      { slug: 'reporter', href: '/docs/libraries/testing/reporter' },
      { slug: 'runner', href: '/docs/libraries/testing/runner' },
    ],
  },
]

/**
 * Supporting library navigation items.
 * Written alphabetically; presented in ecosystem order by {@link byEcosystemRank}.
 */
const supportingLibraries: NavItem[] = [
  {
    slug: 'forge',
    packageName: '@hyperfrontend/forge',
    href: '/docs/libraries/forge',
    children: [
      { slug: 'architecture', href: '/docs/libraries/forge/architecture' },
      { slug: 'address', href: '/docs/libraries/forge/address' },
      { slug: 'any-host', href: '/docs/libraries/forge/any-host' },
      { slug: 'forge', href: '/docs/libraries/forge/forge' },
      { slug: 'forgejo', href: '/docs/libraries/forge/forgejo' },
      { slug: 'github', href: '/docs/libraries/forge/github' },
      { slug: 'gitlab', href: '/docs/libraries/forge/gitlab' },
      { slug: 'hosts', href: '/docs/libraries/forge/hosts' },
      {
        slug: 'runs',
        href: '/docs/libraries/forge/runs',
        children: [{ slug: 'client', href: '/docs/libraries/forge/runs/client' }],
      },
      { slug: 'service', href: '/docs/libraries/forge/service' },
    ],
  },
  {
    slug: 'linter',
    packageName: '@hyperfrontend/linter',
    href: '/docs/libraries/linter',
    children: [
      { slug: 'architecture', href: '/docs/libraries/linter/architecture' },
      { slug: 'helpers', href: '/docs/libraries/linter/helpers' },
      { slug: 'rules', href: '/docs/libraries/linter/rules' },
      { slug: 'testing', href: '/docs/libraries/linter/testing' },
    ],
  },
  { slug: 'logging', packageName: '@hyperfrontend/logging', href: '/docs/libraries/logging' },
  {
    slug: 'project-scope',
    packageName: '@hyperfrontend/project-scope',
    href: '/docs/libraries/project-scope',
    children: [
      { slug: 'architecture', href: '/docs/libraries/project-scope/architecture' },
      { slug: 'cli', href: '/docs/libraries/project-scope/cli' },
      {
        slug: 'core',
        href: '/docs/libraries/project-scope/core',
        children: [
          { slug: 'encoding', href: '/docs/libraries/project-scope/core/encoding' },
          { slug: 'fs', href: '/docs/libraries/project-scope/core/fs' },
          { slug: 'logger', href: '/docs/libraries/project-scope/core/logger' },
          { slug: 'path', href: '/docs/libraries/project-scope/core/path' },
          { slug: 'platform', href: '/docs/libraries/project-scope/core/platform' },
          { slug: 'process', href: '/docs/libraries/project-scope/core/process' },
        ],
      },
      {
        slug: 'heuristics',
        href: '/docs/libraries/project-scope/heuristics',
        children: [
          { slug: 'dependencies', href: '/docs/libraries/project-scope/heuristics/dependencies' },
          { slug: 'entry-points', href: '/docs/libraries/project-scope/heuristics/entry-points' },
          { slug: 'framework', href: '/docs/libraries/project-scope/heuristics/framework' },
          { slug: 'project-type', href: '/docs/libraries/project-scope/heuristics/project-type' },
        ],
      },
      { slug: 'models', href: '/docs/libraries/project-scope/models' },
      { slug: 'nx', href: '/docs/libraries/project-scope/nx' },
      {
        slug: 'project',
        href: '/docs/libraries/project-scope/project',
        children: [
          { slug: 'config', href: '/docs/libraries/project-scope/project/config' },
          { slug: 'package', href: '/docs/libraries/project-scope/project/package' },
          { slug: 'root', href: '/docs/libraries/project-scope/project/root' },
          { slug: 'traversal', href: '/docs/libraries/project-scope/project/traversal' },
        ],
      },
      {
        slug: 'tech',
        href: '/docs/libraries/project-scope/tech',
        children: [
          { slug: 'backend', href: '/docs/libraries/project-scope/tech/backend' },
          { slug: 'build', href: '/docs/libraries/project-scope/tech/build' },
          { slug: 'frontend', href: '/docs/libraries/project-scope/tech/frontend' },
          { slug: 'legacy', href: '/docs/libraries/project-scope/tech/legacy' },
          { slug: 'linting', href: '/docs/libraries/project-scope/tech/linting' },
          { slug: 'monorepo', href: '/docs/libraries/project-scope/tech/monorepo' },
          { slug: 'testing', href: '/docs/libraries/project-scope/tech/testing' },
          { slug: 'types', href: '/docs/libraries/project-scope/tech/types' },
        ],
      },
      { slug: 'vfs', href: '/docs/libraries/project-scope/vfs' },
    ],
  },
  { slug: 'questions', packageName: '@hyperfrontend/questions', href: '/docs/libraries/questions' },
  {
    slug: 'state-machine',
    packageName: '@hyperfrontend/state-machine',
    href: '/docs/libraries/state-machine',
    children: [
      { slug: 'architecture', href: '/docs/libraries/state-machine/architecture' },
      { slug: 'actions', href: '/docs/libraries/state-machine/actions' },
      { slug: 'async-operation', href: '/docs/libraries/state-machine/async-operation' },
      { slug: 'coordinated-async-operation', href: '/docs/libraries/state-machine/coordinated-async-operation' },
      { slug: 'events', href: '/docs/libraries/state-machine/events' },
      { slug: 'lifecycle-aware-component', href: '/docs/libraries/state-machine/lifecycle-aware-component' },
      { slug: 'models', href: '/docs/libraries/state-machine/models' },
      { slug: 'reducer', href: '/docs/libraries/state-machine/reducer' },
      { slug: 'selectors', href: '/docs/libraries/state-machine/selectors' },
      { slug: 'state', href: '/docs/libraries/state-machine/state' },
      { slug: 'state-change', href: '/docs/libraries/state-machine/state-change' },
      { slug: 'store', href: '/docs/libraries/state-machine/store' },
    ],
  },
  {
    slug: 'versioning',
    packageName: '@hyperfrontend/versioning',
    href: '/docs/libraries/versioning',
    children: [
      { slug: 'architecture', href: '/docs/libraries/versioning/architecture' },
      { slug: 'bin', href: '/docs/libraries/versioning/bin' },
      {
        slug: 'changelog',
        href: '/docs/libraries/versioning/changelog',
        children: [
          { slug: 'compare', href: '/docs/libraries/versioning/changelog/compare' },
          { slug: 'models', href: '/docs/libraries/versioning/changelog/models' },
          { slug: 'operations', href: '/docs/libraries/versioning/changelog/operations' },
          { slug: 'parse', href: '/docs/libraries/versioning/changelog/parse' },
          { slug: 'serialize', href: '/docs/libraries/versioning/changelog/serialize' },
        ],
      },
      {
        slug: 'commits',
        href: '/docs/libraries/versioning/commits',
        children: [
          { slug: 'author', href: '/docs/libraries/versioning/commits/author' },
          { slug: 'classify', href: '/docs/libraries/versioning/commits/classify' },
          { slug: 'format', href: '/docs/libraries/versioning/commits/format' },
          { slug: 'models', href: '/docs/libraries/versioning/commits/models' },
          { slug: 'parse', href: '/docs/libraries/versioning/commits/parse' },
          { slug: 'validate', href: '/docs/libraries/versioning/commits/validate' },
        ],
      },
      {
        slug: 'flow',
        href: '/docs/libraries/versioning/flow',
        children: [
          { slug: 'executor', href: '/docs/libraries/versioning/flow/executor' },
          { slug: 'models', href: '/docs/libraries/versioning/flow/models' },
          { slug: 'presets', href: '/docs/libraries/versioning/flow/presets' },
          { slug: 'steps', href: '/docs/libraries/versioning/flow/steps' },
        ],
      },
      {
        slug: 'git',
        href: '/docs/libraries/versioning/git',
        children: [
          { slug: 'models', href: '/docs/libraries/versioning/git/models' },
          { slug: 'operations', href: '/docs/libraries/versioning/git/operations' },
        ],
      },
      {
        slug: 'registry',
        href: '/docs/libraries/versioning/registry',
        children: [
          { slug: 'models', href: '/docs/libraries/versioning/registry/models' },
          { slug: 'npm', href: '/docs/libraries/versioning/registry/npm' },
        ],
      },
      {
        slug: 'repository',
        href: '/docs/libraries/versioning/repository',
        children: [
          { slug: 'models', href: '/docs/libraries/versioning/repository/models' },
          { slug: 'parse', href: '/docs/libraries/versioning/repository/parse' },
          { slug: 'url', href: '/docs/libraries/versioning/repository/url' },
        ],
      },
      {
        slug: 'semver',
        href: '/docs/libraries/versioning/semver',
        children: [
          { slug: 'compare', href: '/docs/libraries/versioning/semver/compare' },
          { slug: 'format', href: '/docs/libraries/versioning/semver/format' },
          { slug: 'increment', href: '/docs/libraries/versioning/semver/increment' },
          { slug: 'models', href: '/docs/libraries/versioning/semver/models' },
          { slug: 'parse', href: '/docs/libraries/versioning/semver/parse' },
        ],
      },
      {
        slug: 'workspace',
        href: '/docs/libraries/versioning/workspace',
        children: [
          { slug: 'discovery', href: '/docs/libraries/versioning/workspace/discovery' },
          { slug: 'models', href: '/docs/libraries/versioning/workspace/models' },
          { slug: 'operations', href: '/docs/libraries/versioning/workspace/operations' },
        ],
      },
    ],
  },
  { slug: 'web-worker', packageName: '@hyperfrontend/web-worker', href: '/docs/libraries/web-worker' },
  {
    slug: 'workspace',
    packageName: '@hyperfrontend/workspace',
    href: '/docs/libraries/workspace',
    children: [
      { slug: 'architecture', href: '/docs/libraries/workspace/architecture' },
      { slug: 'cli', href: '/docs/libraries/workspace/cli' },
      {
        slug: 'executors',
        children: [
          { slug: 'build', href: '/docs/libraries/workspace/executors/build' },
          { slug: 'e2e', href: '/docs/libraries/workspace/executors/e2e' },
          { slug: 'publish', href: '/docs/libraries/workspace/executors/publish' },
          { slug: 'service', href: '/docs/libraries/workspace/executors/service' },
          { slug: 'test', href: '/docs/libraries/workspace/executors/test' },
          { slug: 'typecheck', href: '/docs/libraries/workspace/executors/typecheck' },
          { slug: 'version', href: '/docs/libraries/workspace/executors/version' },
          { slug: 'version-batch', href: '/docs/libraries/workspace/executors/version-batch' },
          { slug: 'version-check', href: '/docs/libraries/workspace/executors/version-check' },
        ],
      },
      {
        slug: 'generators',
        href: '/docs/libraries/workspace/generators',
        children: [
          { slug: 'application', href: '/docs/libraries/workspace/generators/application' },
          { slug: 'hooks', href: '/docs/libraries/workspace/generators/hooks' },
          { slug: 'library', href: '/docs/libraries/workspace/generators/library' },
          { slug: 'make-publishable', href: '/docs/libraries/workspace/generators/make-publishable' },
          { slug: 'move', href: '/docs/libraries/workspace/generators/move' },
          { slug: 'rename', href: '/docs/libraries/workspace/generators/rename' },
          { slug: 'service', href: '/docs/libraries/workspace/generators/service' },
          { slug: 'workspace', href: '/docs/libraries/workspace/generators/workspace' },
        ],
      },
      { slug: 'git-hooks', href: '/docs/libraries/workspace/git-hooks' },
      { slug: 'graph', href: '/docs/libraries/workspace/graph' },
      { slug: 'hooks', href: '/docs/libraries/workspace/hooks' },
      { slug: 'lint', href: '/docs/libraries/workspace/lint' },
      { slug: 'progress', href: '/docs/libraries/workspace/progress' },
      { slug: 'runner', href: '/docs/libraries/workspace/runner' },
    ],
  },
]

/**
 * Utility library navigation items.
 * Written alphabetically; presented in ecosystem order by {@link byEcosystemRank}, under their own `Utils` group.
 */
const utilsLibraries: NavItem[] = [
  { slug: 'data-utils', packageName: '@hyperfrontend/data-utils', href: '/docs/libraries/utils/data' },
  { slug: 'function-utils', packageName: '@hyperfrontend/function-utils', href: '/docs/libraries/utils/function' },
  {
    slug: 'immutable-api-utils',
    packageName: '@hyperfrontend/immutable-api-utils',
    href: '/docs/libraries/utils/immutable-api',
    children: [
      {
        slug: 'built-in-copy',
        children: [
          { slug: 'array', href: '/docs/libraries/utils/immutable-api/built-in-copy/array' },
          { slug: 'console', href: '/docs/libraries/utils/immutable-api/built-in-copy/console' },
          { slug: 'date', href: '/docs/libraries/utils/immutable-api/built-in-copy/date' },
          { slug: 'encoding', href: '/docs/libraries/utils/immutable-api/built-in-copy/encoding' },
          { slug: 'error', href: '/docs/libraries/utils/immutable-api/built-in-copy/error' },
          { slug: 'function', href: '/docs/libraries/utils/immutable-api/built-in-copy/function' },
          { slug: 'json', href: '/docs/libraries/utils/immutable-api/built-in-copy/json' },
          { slug: 'map', href: '/docs/libraries/utils/immutable-api/built-in-copy/map' },
          { slug: 'math', href: '/docs/libraries/utils/immutable-api/built-in-copy/math' },
          { slug: 'messaging', href: '/docs/libraries/utils/immutable-api/built-in-copy/messaging' },
          { slug: 'number', href: '/docs/libraries/utils/immutable-api/built-in-copy/number' },
          { slug: 'object', href: '/docs/libraries/utils/immutable-api/built-in-copy/object' },
          { slug: 'promise', href: '/docs/libraries/utils/immutable-api/built-in-copy/promise' },
          { slug: 'reflect', href: '/docs/libraries/utils/immutable-api/built-in-copy/reflect' },
          { slug: 'regexp', href: '/docs/libraries/utils/immutable-api/built-in-copy/regexp' },
          { slug: 'set', href: '/docs/libraries/utils/immutable-api/built-in-copy/set' },
          { slug: 'string', href: '/docs/libraries/utils/immutable-api/built-in-copy/string' },
          { slug: 'symbol', href: '/docs/libraries/utils/immutable-api/built-in-copy/symbol' },
          { slug: 'timers', href: '/docs/libraries/utils/immutable-api/built-in-copy/timers' },
          { slug: 'typed-arrays', href: '/docs/libraries/utils/immutable-api/built-in-copy/typed-arrays' },
          { slug: 'url', href: '/docs/libraries/utils/immutable-api/built-in-copy/url' },
          { slug: 'weak-map', href: '/docs/libraries/utils/immutable-api/built-in-copy/weak-map' },
          { slug: 'weak-set', href: '/docs/libraries/utils/immutable-api/built-in-copy/weak-set' },
          { slug: 'websocket', href: '/docs/libraries/utils/immutable-api/built-in-copy/websocket' },
        ],
      },
      { slug: 'locked', href: '/docs/libraries/utils/immutable-api/locked' },
      { slug: 'locked-prop-descriptors', href: '/docs/libraries/utils/immutable-api/locked-prop-descriptors' },
      { slug: 'locked-props', href: '/docs/libraries/utils/immutable-api/locked-props' },
    ],
  },
  { slug: 'json-utils', packageName: '@hyperfrontend/json-utils', href: '/docs/libraries/utils/json' },
  { slug: 'list-utils', packageName: '@hyperfrontend/list-utils', href: '/docs/libraries/utils/list' },
  { slug: 'random-generator-utils', packageName: '@hyperfrontend/random-generator-utils', href: '/docs/libraries/utils/random-generator' },
  {
    slug: 'string-utils',
    packageName: '@hyperfrontend/string-utils',
    href: '/docs/libraries/utils/string',
    children: [
      { slug: 'browser', href: '/docs/libraries/utils/string/browser' },
      { slug: 'node', href: '/docs/libraries/utils/string/node' },
    ],
  },
  { slug: 'time-utils', packageName: '@hyperfrontend/time-utils', href: '/docs/libraries/utils/time' },
  {
    slug: 'ui-utils',
    packageName: '@hyperfrontend/ui-utils',
    href: '/docs/libraries/utils/ui',
    children: [
      { slug: 'audio', href: '/docs/libraries/utils/ui/audio' },
      { slug: 'color', href: '/docs/libraries/utils/ui/color' },
      { slug: 'component', href: '/docs/libraries/utils/ui/component' },
      { slug: 'element', href: '/docs/libraries/utils/ui/element' },
      { slug: 'event', href: '/docs/libraries/utils/ui/event' },
      { slug: 'misc', href: '/docs/libraries/utils/ui/misc' },
      { slug: 'mobile', href: '/docs/libraries/utils/ui/mobile' },
      { slug: 'selector', href: '/docs/libraries/utils/ui/selector' },
      { slug: 'style', href: '/docs/libraries/utils/ui/style' },
      { slug: 'time', href: '/docs/libraries/utils/ui/time' },
    ],
  },
]

/**
 * Getting started section navigation.
 */
const gettingStarted: NavItem[] = [
  // why: `/docs` renders the page titled Getting Started, so the entry pointing at it carries that name; labelling it Installation sent readers looking for Getting Started past the canonical page.
  { slug: 'Getting Started', href: '/docs' },
  { slug: 'Quick Start', href: '/docs/quick-start' },
  { slug: 'Core Concepts', href: '/docs/core-concepts' },
  { slug: 'Security Model', href: '/docs/core-concepts/security' },
]

/**
 * Main navigation link items for header/mobile main nav.
 */
export const mainNavLinks = [
  { slug: 'Docs', href: '/docs' },
  { slug: 'Guides', href: '/docs/guides' },
  { slug: 'Demos', href: '/demos' },
  { slug: 'Articles', href: '/articles' },
  { slug: 'Architecture', href: '/architecture' },
]

/**
 * Complete documentation navigation structure.
 *
 * This is the canonical navigation data used by both
 * the desktop sidebar and mobile menu components.
 */
export const docsNavigation: NavItem[] = [
  {
    slug: 'Getting Started',
    children: gettingStarted,
  },
  {
    slug: 'Guides & Tutorials',
    href: '/docs/guides',
  },
  // why: Libraries is both the ecosystem landing page and the parent of every package subtree, so its label links and its caret expands, the same split the package entries below it already use.
  // why: the packages are listed in the order the library index presents the ecosystem, flagship first, so the two surfaces cannot drift; the utilities keep their own group, ordered by the same rule inside it, because a reader looks for a utility by knowing it is one.
  {
    slug: 'Libraries',
    href: '/docs/libraries',
    children: [
      ...byEcosystemRank([...coreLibraries, ...supportingLibraries]),
      { slug: 'Utils', children: byEcosystemRank(utilsLibraries) },
    ],
  },
  {
    slug: 'Articles',
    href: '/articles',
  },
  {
    slug: 'Manifesto',
    href: '/docs/manifesto',
  },
  {
    slug: 'Contributing',
    href: '/docs/contributing',
    children: [
      { slug: 'Dependency graph', href: '/docs/contributing/graph' },
      { slug: 'Pipeline', href: '/docs/contributing/pipeline' },
    ],
  },
  {
    slug: 'Node.js support',
    href: '/docs/node-support',
  },
  {
    slug: 'Acknowledgments',
    href: '/docs/acknowledgments',
  },
  {
    slug: 'Regarding AI',
    href: '/docs/regarding-ai',
  },
  // why: the way to reach a person sits at the end of the project pages, where a reader who has run out of documentation is already looking; the footer carries the same link on every page outside the shell
  {
    slug: 'Support',
    href: '/support',
  },
]

/** Suffix carried by every utility package slug, redundant once the entry sits under `Utils`. */
const UTILS_SLUG_SUFFIX = '-utils'

/**
 * Formats a navigation entry's label.
 *
 * A label drops the context its group already supplies: package entries read as
 * their slug rather than the full `@hyperfrontend/` name, and a utility package
 * under `Utils` drops the `-utils` suffix too, so
 * `@hyperfrontend/random-generator-utils` is listed as `random-generator`. Both
 * navigations call this, so the sidebar and the drawer always agree.
 *
 * Only the label is shortened. The canonical package name stays on
 * `packageName` for the page itself, its metadata, and every npm-facing surface.
 *
 * @param item - The navigation item to label.
 * @returns The text to render for that entry.
 */
export function getNavLabel(item: NavItem): string {
  if (item.packageName && item.slug.endsWith(UTILS_SLUG_SUFFIX)) return item.slug.slice(0, -UTILS_SLUG_SUFFIX.length)
  return item.slug
}
