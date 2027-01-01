import type { ProductId } from './products'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { ecosystemRank } from './ecosystem'
import { getProduct, PRODUCTS, productHref } from './products'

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
  /** Whether the entry is the shared page of an isomorphic entry, which each platform's entry point imports */
  isomorphic?: boolean
  /** The product the entry introduces, drawn with its anchor package's mark */
  product?: ProductId
  /** Whether the entry is a page of prose about a product, such as its quick start, rather than an import path */
  page?: boolean
  /** A word the label carries in a quieter weight, naming what the entry is where its group does not already say so */
  qualifier?: string
}

/** Kind of icon a navigation entry shows: a published package or product, an architecture document, a page of prose, a submodule, or an isomorphic entry's shared page. */
export type NavIconKind = 'package' | 'architecture' | 'page' | 'submodule' | 'isomorphic'

/**
 * Classify a navigation entry for icon display. A node is a `package` when it
 * carries a `packageName` or introduces a product, an `architecture` document
 * when it is the reserved `architecture` entry inside a package's subtree, a
 * `page` when it is prose about a product, a `submodule` for any other node
 * inside a package's subtree, and otherwise a grouping/section entry (no
 * icon).
 *
 * The `architecture` slug is reserved: each library's ARCHITECTURE.md is
 * published at `/docs/libraries/<lib>/architecture`, so a real entrypoint can
 * never occupy that route. Architecture pages and product pages are prose, not
 * importable endpoints, and get distinct icons so they are not mistaken for
 * one.
 *
 * Depth alone is not enough: top-level entries include sections like
 * `Get started` and `Libraries`, and utility packages sit two levels deep.
 *
 * @param item - The navigation item to classify.
 * @param insidePackage - Whether an ancestor of this item is a package.
 * @returns The icon kind, or `null` for grouping/section entries.
 */
export function getNavIconKind(item: NavItem, insidePackage: boolean): NavIconKind | null {
  if (item.packageName || item.product) return 'package'
  if (item.page) return 'page'
  if (insidePackage && item.slug === 'architecture') return 'architecture'
  if (insidePackage && item.isomorphic) return 'isomorphic'
  if (insidePackage) return 'submodule'
  return null
}

/**
 * The package whose mark an entry is drawn with.
 *
 * @param item - The navigation item
 * @returns The entry's own package, or its product's anchor package; undefined for an entry that is neither
 *
 * @example
 * ```typescript
 * navMarkPackage({ slug: 'Forge', product: 'forge', href: '/solutions/forge' }) // '@hyperfrontend/forge'
 * ```
 */
export function navMarkPackage(item: NavItem): string | undefined {
  return item.packageName ?? (item.product ? getProduct(item.product).packageName : undefined)
}

/**
 * Order package entries the way the library index orders the ecosystem.
 *
 * The index is the site's one statement of which package a reader should
 * meet first, and the navigation is a list of the same packages, so it
 * reads the same statement rather than keeping an order of its own: the
 * complete solutions, then the focused libraries, then the single-purpose
 * utilities. The index draws that as levels and columns; the navigation
 * flattens it, level by level and then in each level's own order.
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
    children: [{ slug: 'common', href: '/docs/libraries/cryptography/common' }],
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
      { slug: 'channel', href: '/docs/libraries/network-protocol/channel', isomorphic: true },
      { slug: 'data', href: '/docs/libraries/network-protocol/data', isomorphic: true },
      { slug: 'packet', href: '/docs/libraries/network-protocol/packet', isomorphic: true },
      { slug: 'receiver', href: '/docs/libraries/network-protocol/receiver', isomorphic: true },
      { slug: 'sender', href: '/docs/libraries/network-protocol/sender', isomorphic: true },
      { slug: 'v3', href: '/docs/libraries/network-protocol/v3', isomorphic: true },
      { slug: 'v4', href: '/docs/libraries/network-protocol/v4', isomorphic: true },
      { slug: 'queue', href: '/docs/libraries/network-protocol/queue' },
      { slug: 'routing', href: '/docs/libraries/network-protocol/routing' },
      { slug: 'security', href: '/docs/libraries/network-protocol/security' },
      { slug: 'topic', href: '/docs/libraries/network-protocol/topic' },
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
 * Written alphabetically; presented in ecosystem order by {@link byEcosystemRank}, under their own `Utilities` group.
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
 * Pages of prose that introduce a product, listed under it after its package
 * overview. Only Features has any today: its quick start and the
 * two concept pages a host and a feature author read before the reference.
 */
const PRODUCT_PAGES: Readonly<Record<ProductId, readonly NavItem[]>> = {
  workspace: [],
  forge: [],
  features: [
    { slug: 'Quick start', href: '/docs/quick-start', page: true },
    { slug: 'Core concepts', href: '/docs/core-concepts', page: true },
    { slug: 'Security model', href: '/docs/core-concepts/security', page: true },
  ],
}

/** Every package entry, before it is placed under a product or under Libraries. */
const packageEntries: readonly NavItem[] = [...coreLibraries, ...supportingLibraries]

/** The anchor packages of the products, which are reached through their product rather than through Libraries. */
const ANCHOR_PACKAGES = createSet(PRODUCTS.map((product) => product.packageName))

/**
 * Order a product's children so its package overview leads.
 *
 * The package is the way into everything the product ships, so it is pinned
 * first, whatever order the pages of prose beside it are written in; those
 * keep their own order after it. The sort is stable, so only the package moves.
 *
 * @param children - The product's child entries in any order
 * @returns The same entries, package entries first
 *
 * @example
 * ```typescript
 * overviewFirst([{ slug: 'Quick start', page: true }, { slug: 'features', packageName: '@hyperfrontend/features' }])
 * // [{ slug: 'features', … }, { slug: 'Quick start', … }]
 * ```
 */
export function overviewFirst(children: readonly NavItem[]): NavItem[] {
  return [...children].sort((a, b) => Number(Boolean(b.packageName)) - Number(Boolean(a.packageName)))
}

/**
 * One product's entry: the product by name, carrying its anchor package's
 * pages beneath it.
 *
 * While the product's own page is planned, {@link productHref} is the anchor
 * package's documentation, so the entry is that package's entry renamed for
 * the product, and no route gets two entries. Once the page is live, the entry
 * links to it and the package becomes its child, pinned ahead of the product's
 * pages of prose by {@link overviewFirst}.
 *
 * The package then sits one step below an entry of the same name and mark, so
 * it carries the qualifier `package`: the product entry introduces, the package
 * entry documents what a reader installs. Under Libraries every entry is a
 * package, so none there needs saying.
 *
 * @param productId - Identifier of the product the entry introduces
 * @returns The navigation entry for it
 */
function productEntry(productId: ProductId): NavItem {
  const product = getProduct(productId)
  const anchor = packageEntries.find((item) => item.packageName === product.packageName)
  const pages = PRODUCT_PAGES[productId]
  if (anchor === undefined) return { slug: product.name, href: productHref(product), product: productId, children: [...pages] }
  if (product.page === 'live') {
    return {
      slug: product.name,
      href: productHref(product),
      product: productId,
      children: overviewFirst([...pages, { ...anchor, qualifier: 'package' }]),
    }
  }
  return { ...anchor, slug: product.name, product: productId, children: [...pages, ...(anchor.children ?? [])] }
}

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
 * One product as the header's product menu offers it.
 */
export interface ProductNavLink {
  /** Stable product identifier */
  id: ProductId
  /** Product name */
  name: string
  /** Where the product is introduced today, through {@link productHref} */
  href: string
  /** Anchor package, whose mark and hue the product is drawn with */
  packageName: string
  /** What the product lets a developer do, in one sentence */
  proposition: string
}

/** The products, in presentation order, as the header's product menu lists them. */
export const productNavLinks: readonly ProductNavLink[] = PRODUCTS.map((product) => ({
  id: product.id,
  name: product.name,
  href: productHref(product),
  packageName: product.packageName,
  proposition: product.proposition,
}))

/**
 * Complete documentation navigation structure.
 *
 * This is the canonical navigation data used by both
 * the desktop sidebar and mobile menu components.
 */
export const docsNavigation: NavItem[] = [
  // why: `/docs` orients a reader between the products and the libraries, so its entry is named for what a reader does there rather than for a product's install steps
  { slug: 'Get started', href: '/docs' },
  {
    slug: 'Guides & Tutorials',
    href: '/docs/guides',
  },
  // why: each product is a way in of its own, named for the product rather than its package, and sits above the libraries because a reader who arrives with a whole problem should meet the whole solution first
  ...PRODUCTS.map((product) => productEntry(product.id)),
  // why: Libraries is both the ecosystem landing page and the parent of every package subtree, so its label links and its caret expands, the same split the package entries below it already use.
  // why: the packages are listed in the order the library index presents the ecosystem, so the two surfaces cannot drift; the utilities keep their own group, ordered by the same rule inside it, because a reader looks for a utility by knowing it is one.
  {
    slug: 'Libraries',
    href: '/docs/libraries',
    children: [
      ...byEcosystemRank(packageEntries.filter((item) => !ANCHOR_PACKAGES.has(item.packageName ?? ''))),
      // why: the utilities have a page of their own that introduces them, so the group's label links to it and its caret expands, the split Libraries itself uses
      { slug: 'Utilities', href: '/docs/libraries/utils', children: byEcosystemRank(utilsLibraries) },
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
  // why: the download history and the package sizes cover every package at once, so they sit with the other project pages; listed here, the page above them links them, as every documentation page then does
  {
    slug: 'Downloads',
    href: '/docs/downloads',
  },
  {
    slug: 'Package sizes',
    href: '/docs/sizes',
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

/** Routes the main links already carry, which the drawer lists once, among them. */
const MAIN_ROUTES = createSet(mainNavLinks.map((link) => link.href))

/**
 * The documentation tree as the drawer lists it beneath the main links.
 *
 * The drawer stacks the main links above the tree, so a top-level entry whose
 * route is already a main link would be offered twice in one column. It is
 * dropped here, and the main link above answers for it; the sidebar keeps it,
 * because the sidebar stands beside a header that lists the main links in a
 * row of their own.
 */
export const drawerNavigation: NavItem[] = docsNavigation.filter((item) => item.href === undefined || !MAIN_ROUTES.has(item.href))

/** Suffix carried by every utility package slug, redundant once the entry sits under `Utilities`. */
const UTILS_SLUG_SUFFIX = '-utils'

/**
 * Formats a navigation entry's label.
 *
 * A label drops the context its group already supplies: package entries read as
 * their slug rather than the full `@hyperfrontend/` name, and a utility package
 * under `Utilities` drops the `-utils` suffix too, so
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
