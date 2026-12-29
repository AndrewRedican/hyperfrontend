import { describe, expect, it } from 'vitest'
import { cachedTarballs, pinnedPeers, pinnedServices, registryPackages } from './repo-facts'

/** What a lockfile holds for one package: where it resolves to, and whether it is a link into the repository. */
interface LockEntry {
  /** Where the package comes from */
  resolved?: string
  /** Whether the entry is a link to a workspace package */
  link?: boolean
}

/**
 * The text of a lockfile that holds some packages.
 *
 * @param packages - Each package's entry, under its path in the install
 * @returns The file as npm would write it
 */
function lockfile(packages: Record<string, LockEntry>): string {
  return JSON.stringify({ name: 'docs-site', lockfileVersion: 3, requires: true, packages })
}

/**
 * Where the registry serves a tarball of the scope from.
 *
 * @param name - The package's name after the scope
 * @param version - Which release of it the tarball is
 * @returns The address a lockfile or a cache would hold
 */
function tarball(name: string, version: string): string {
  return `https://registry.npmjs.org/@hyperfrontend/${name}/-/${name}-${version}.tgz`
}

/**
 * One line of a cache index.
 *
 * @param entry - What the cache wrote after the hash
 * @returns The hash, a tab, and the entry as JSON
 */
function indexLine(entry: unknown): string {
  return `1f0a6c2e9d3b47a1c5e8f2d4b6a7c9e0f1a2b3c4\t${JSON.stringify(entry)}`
}

describe('registryPackages', () => {
  it('names a package of the scope the lockfile takes from the registry', () => {
    expect(registryPackages(lockfile({ 'node_modules/@hyperfrontend/logging': { resolved: tarball('logging', '1.0.6') } }))).toEqual([
      '@hyperfrontend/logging',
    ])
  })

  it('passes over an entry that is not under a dependency directory', () => {
    expect(registryPackages(lockfile({ 'aaaaaaaaaaaa@hyperfrontend/logging': { resolved: tarball('logging', '1.0.6') } }))).toEqual([])
  })

  it('passes over the scope directory itself', () => {
    expect(registryPackages(lockfile({ 'node_modules/@hyperfrontend/': { resolved: tarball('logging', '1.0.6') } }))).toEqual([])
  })

  it('puts the packages in name order', () => {
    const text = lockfile({
      'node_modules/@hyperfrontend/logging': { resolved: tarball('logging', '1.0.6') },
      'node_modules/@hyperfrontend/features': { resolved: tarball('features', '0.15.3') },
      'node_modules/@hyperfrontend/forge': { resolved: tarball('forge', '0.13.1') },
    })
    expect(registryPackages(text)).toEqual(['@hyperfrontend/features', '@hyperfrontend/forge', '@hyperfrontend/logging'])
  })

  it('leaves out a package packed into a tarball beside the lockfile', () => {
    const text = lockfile({
      'node_modules/@hyperfrontend/demo-clock-shell': { resolved: 'file:vendor/hyperfrontend-demo-clock-shell-0.1.0.tgz' },
    })
    expect(registryPackages(text)).toEqual([])
  })

  it('leaves out a package linked from the repository', () => {
    expect(registryPackages(lockfile({ 'node_modules/@hyperfrontend/logging': { resolved: 'libs/logging', link: true } }))).toEqual([])
  })

  it('leaves out an entry that resolves to nothing', () => {
    expect(registryPackages(lockfile({ 'node_modules/@hyperfrontend/logging': {} }))).toEqual([])
  })

  it('leaves out a package of the scope served by another registry', () => {
    const text = lockfile({
      'node_modules/@hyperfrontend/logging': { resolved: 'https://npm.pkg.github.com/@hyperfrontend/logging/-/logging-1.0.6.tgz' },
    })
    expect(registryPackages(text)).toEqual([])
  })

  it('leaves out a package of another scope', () => {
    expect(
      registryPackages(lockfile({ 'node_modules/@types/node': { resolved: 'https://registry.npmjs.org/@types/node/-/node-25.9.9.tgz' } }))
    ).toEqual([])
  })

  it('leaves out a package with no scope', () => {
    expect(
      registryPackages(
        lockfile({ 'node_modules/typescript': { resolved: 'https://registry.npmjs.org/typescript/-/typescript-6.0.2.tgz' } })
      )
    ).toEqual([])
  })

  it('leaves out a package nested under one of the scope', () => {
    const text = lockfile({
      'node_modules/@hyperfrontend/features/node_modules/typescript': {
        resolved: 'https://registry.npmjs.org/typescript/-/typescript-6.0.2.tgz',
      },
    })
    expect(registryPackages(text)).toEqual([])
  })

  it('names a package of the scope nested under another package', () => {
    const text = lockfile({ 'node_modules/some-host/node_modules/@hyperfrontend/logging': { resolved: tarball('logging', '1.0.6') } })
    expect(registryPackages(text)).toEqual(['@hyperfrontend/logging'])
  })

  it('names a package of the scope nested under another of the scope by its own name', () => {
    const text = lockfile({
      'node_modules/@hyperfrontend/features/node_modules/@hyperfrontend/logging': { resolved: tarball('logging', '1.0.5') },
    })
    expect(registryPackages(text)).toEqual(['@hyperfrontend/logging'])
  })

  it('names a package once however many places the install holds it', () => {
    const text = lockfile({
      'node_modules/@hyperfrontend/logging': { resolved: tarball('logging', '1.0.6') },
      'node_modules/some-host/node_modules/@hyperfrontend/logging': { resolved: tarball('logging', '1.0.5') },
      'node_modules/@hyperfrontend/features/node_modules/@hyperfrontend/logging': { resolved: tarball('logging', '1.0.4') },
    })
    expect(registryPackages(text)).toEqual(['@hyperfrontend/logging'])
  })

  it('keeps the registry packages among the linked and the packed', () => {
    const text = lockfile({
      '': {},
      'libs/logging': {},
      'node_modules/@hyperfrontend/versioning': { resolved: tarball('versioning', '0.14.0') },
      'node_modules/@hyperfrontend/logging': { resolved: 'libs/logging', link: true },
      'node_modules/@hyperfrontend/hf-link': { resolved: 'file:libs/workspace/bin' },
      'node_modules/prettier': { resolved: 'https://registry.npmjs.org/prettier/-/prettier-3.8.0.tgz' },
    })
    expect(registryPackages(text)).toEqual(['@hyperfrontend/versioning'])
  })

  it('names nothing for a lockfile that lists no packages', () => {
    expect(registryPackages(JSON.stringify({ name: 'docs-site', lockfileVersion: 3 }))).toEqual([])
  })
})

describe('pinnedPeers', () => {
  it('reads a version at the end of a sentence without the full stop', () => {
    expect(pinnedPeers(['installs @hyperfrontend/server@0.2.0.', "peers: ['@hyperfrontend/server@0.2.0']"])).toEqual({
      '@hyperfrontend/server': [1, 2],
    })
  })

  it('counts two versions of one package as two fetches', () => {
    expect(pinnedPeers(["peers: ['@hyperfrontend/server@0.2.0']", "peers: ['@hyperfrontend/server@0.3.0']"])).toEqual({
      '@hyperfrontend/server': [2, 2],
    })
  })

  it('counts one version two suites name once, and at most once a suite', () => {
    expect(pinnedPeers(["peers: ['@hyperfrontend/server@0.2.0']", "peers: ['@hyperfrontend/server@0.2.0']"])).toEqual({
      '@hyperfrontend/server': [1, 2],
    })
  })

  it('counts a version one suite names twice as one mention', () => {
    const suite = "install({ peers: ['@hyperfrontend/server@0.2.0'] })\ninstall({ peers: ['@hyperfrontend/server@0.2.0'] })"
    expect(pinnedPeers([suite])).toEqual({ '@hyperfrontend/server': [1, 1] })
  })

  it('counts two versions one suite names as two fetches', () => {
    expect(pinnedPeers(["peers: ['@hyperfrontend/server@0.2.0', '@hyperfrontend/server@0.3.0']"])).toEqual({
      '@hyperfrontend/server': [2, 2],
    })
  })

  it('counts the versions apart from the mentions across suites', () => {
    const suites = ["peers: ['@hyperfrontend/server@0.2.0', '@hyperfrontend/server@0.3.0']", "peers: ['@hyperfrontend/server@0.3.0']"]
    expect(pinnedPeers(suites)).toEqual({ '@hyperfrontend/server': [2, 3] })
  })

  it('tells a prerelease from the release it leads to', () => {
    expect(pinnedPeers(["peers: ['@hyperfrontend/server@1.0.0-beta.1', '@hyperfrontend/server@1.0.0']"])).toEqual({
      '@hyperfrontend/server': [2, 2],
    })
  })

  it('counts each package on its own', () => {
    const suites = [
      "peers: ['@hyperfrontend/server@0.2.0', '@hyperfrontend/immutable-api-utils@0.3.0']",
      "peers: ['@hyperfrontend/server@0.3.0']",
    ]
    expect(pinnedPeers(suites)).toEqual({ '@hyperfrontend/immutable-api-utils': [1, 1], '@hyperfrontend/server': [2, 2] })
  })

  it('lists the packages in name order', () => {
    const suites = ["peers: ['@hyperfrontend/server@0.2.0']", "peers: ['@hyperfrontend/logging@1.0.6', '@hyperfrontend/features@0.15.3']"]
    expect(Object.keys(pinnedPeers(suites))).toEqual(['@hyperfrontend/features', '@hyperfrontend/logging', '@hyperfrontend/server'])
  })

  it('passes over a pinned package of another scope', () => {
    expect(pinnedPeers(["peers: ['@example/server@0.2.0', 'react@19.2.0']"])).toEqual({})
  })

  it('passes over a package of the scope named without a version', () => {
    expect(pinnedPeers(["import { serve } from '@hyperfrontend/server'"])).toEqual({})
  })

  it('passes over a package of the scope named by a tag', () => {
    expect(pinnedPeers(["peers: ['@hyperfrontend/server@latest']"])).toEqual({})
  })

  it('passes over a version that is not three figures', () => {
    expect(pinnedPeers(["peers: ['@hyperfrontend/server@0.2']"])).toEqual({})
  })

  it('names nothing for no suites', () => {
    expect(pinnedPeers([])).toEqual({})
  })
})

describe('pinnedServices', () => {
  const declaration = [
    "import { defineRailway, github, service } from 'railway/iac'",
    '',
    'export default defineRailway(() => {',
    "  const hyperfrontend = github('AndrewRedican/hyperfrontend', { checkSuites: false, rootDirectory: '/' })",
    "  const koiVue = service('koi-vue', {",
    '    source: hyperfrontend,',
    '    build: {',
    "      buildCommand: 'npm i && npx hf run-many -t build -p demo-koi-fish-vue',",
    "      builder: 'RAILPACK',",
    '    },',
    "    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/koi-pond/site/fish-vue --host 0.0.0.0',",
    "    healthcheck: '/',",
    '  })',
    "  const statistics = service('statistics', {",
    '    source: hyperfrontend,',
    "    start: 'node dist/apps/statistics/main.cjs',",
    '  })',
    "  const docsSite = service('docs-site', {",
    '    source: hyperfrontend,',
    "    build: { buildCommand: 'npm i && npx -y @hyperfrontend/features@0.15.3 build' },",
    '  })',
    "  const heartbeat = service('heartbeat', {",
    '    source: hyperfrontend,',
    "    start: 'npx -y @hyperfrontend/features@0.15.3 serve --root dist/apps/demos/heartbeat/app --host 0.0.0.0',",
    '  })',
    '  return project({ services: [koiVue, statistics, docsSite, heartbeat] })',
    '})',
    '',
  ].join('\n')

  it('names the services whose start command installs a pinned package, in the order declared', () => {
    expect(pinnedServices(declaration)).toEqual(['koi-vue', 'heartbeat'])
  })

  it('names a service declared in the least it can be', () => {
    expect(pinnedServices("service('koi-vue', {\n    start: 'npx -y @hyperfrontend/features@0.15.3 serve',\n  })")).toEqual(['koi-vue'])
  })

  it('leaves out a service started by a command that installs nothing', () => {
    expect(pinnedServices("service('statistics', {\n    start: 'node dist/apps/statistics/main.cjs',\n  })")).toEqual([])
  })

  it('leaves out a service that pins a package in its build and has no start command', () => {
    expect(
      pinnedServices("service('docs-site', {\n    build: { buildCommand: 'npx -y @hyperfrontend/features@0.15.3 build' },\n  })")
    ).toEqual([])
  })

  it('leaves out a service that starts a package of the scope with no version', () => {
    expect(pinnedServices("service('koi-vue', {\n    start: 'npx -y @hyperfrontend/features serve',\n  })")).toEqual([])
  })

  it('leaves out a service that starts a pinned package of another scope', () => {
    expect(pinnedServices("service('koi-vue', {\n    start: 'npx -y @example/features@0.15.3 serve',\n  })")).toEqual([])
  })

  it('does not take the start command of the next service for one that has none', () => {
    const two =
      "service('docs-site', {\n    source: hyperfrontend,\n  })\n  service('koi-vue', {\n    start: 'npx -y @hyperfrontend/features@0.15.3 serve',\n  })"
    expect(pinnedServices(two)).toEqual(['koi-vue'])
  })

  it('gives the same answer when asked twice', () => {
    pinnedServices(declaration)
    expect(pinnedServices(declaration)).toEqual(['koi-vue', 'heartbeat'])
  })

  it('names nothing for a declaration of no services', () => {
    expect(pinnedServices('export default defineRailway(() => project({ services: [] }))\n')).toEqual([])
  })
})

describe('cachedTarballs', () => {
  const key = `make-fetch-happen:request-cache:${tarball('logging', '1.0.6')}`
  const stored = { key, integrity: 'sha512-9Jq0', time: 1798057092760, size: 18412 }

  it('reads the address and the time of a tarball the cache stored', () => {
    expect(cachedTarballs(`${indexLine(stored)}\n`)).toEqual([{ url: tarball('logging', '1.0.6'), time: 1798057092760 }])
  })

  it('reads every entry of a file, in its order', () => {
    const again = { ...stored, time: 1798057099000 }
    expect(cachedTarballs(`\n${indexLine(stored)}\n${indexLine(again)}`).map((entry) => entry.time)).toEqual([1798057092760, 1798057099000])
  })

  it('reads the entry that follows a line cut short', () => {
    expect(cachedTarballs(`${indexLine(stored).slice(0, 80)}\n${indexLine(stored)}\n`)).toHaveLength(1)
  })

  it('passes over a line with no tab', () => {
    expect(cachedTarballs(`${JSON.stringify(stored)}\n`)).toEqual([])
  })

  it('passes over a line whose entry is not JSON', () => {
    expect(
      cachedTarballs('1f0a6c2e\t{"key":"make-fetch-happen:request-cache:https://registry.npmjs.org/@hyperfrontend/logging/-/logg\n')
    ).toEqual([])
  })

  it('passes over an entry that is null', () => {
    expect(cachedTarballs(`${indexLine(null)}\n`)).toEqual([])
  })

  it('passes over an entry that is a list', () => {
    expect(cachedTarballs(`${indexLine([stored])}\n`)).toEqual([])
  })

  it('passes over an entry with no key', () => {
    expect(cachedTarballs(`${indexLine({ time: 1798057092760 })}\n`)).toEqual([])
  })

  it('passes over an entry with no time', () => {
    expect(cachedTarballs(`${indexLine({ key })}\n`)).toEqual([])
  })

  it('passes over an entry whose time is text', () => {
    expect(cachedTarballs(`${indexLine({ key, time: '2026-12-23T20:18:12.760Z' })}\n`)).toEqual([])
  })

  it('passes over an entry that is not a request', () => {
    expect(cachedTarballs(`${indexLine({ ...stored, key: `pacote:tarball:${tarball('logging', '1.0.6')}` })}\n`)).toEqual([])
  })

  it('passes over a tarball of another scope', () => {
    const other = { ...stored, key: 'make-fetch-happen:request-cache:https://registry.npmjs.org/@types/node/-/node-25.9.9.tgz' }
    expect(cachedTarballs(`${indexLine(other)}\n`)).toEqual([])
  })

  it('passes over a tarball with no scope', () => {
    const other = { ...stored, key: 'make-fetch-happen:request-cache:https://registry.npmjs.org/typescript/-/typescript-6.0.2.tgz' }
    expect(cachedTarballs(`${indexLine(other)}\n`)).toEqual([])
  })

  it('passes over a tarball of the scope from another registry', () => {
    const other = {
      ...stored,
      key: 'make-fetch-happen:request-cache:https://npm.pkg.github.com/@hyperfrontend/logging/-/logging-1.0.6.tgz',
    }
    expect(cachedTarballs(`${indexLine(other)}\n`)).toEqual([])
  })

  it('passes over a request of the scope that is not for a tarball', () => {
    const packument = { ...stored, key: 'make-fetch-happen:request-cache:https://registry.npmjs.org/@hyperfrontend/logging' }
    expect(cachedTarballs(`${indexLine(packument)}\n`)).toEqual([])
  })

  it('keeps the tarballs of the scope among the other entries', () => {
    const other = { ...stored, key: 'make-fetch-happen:request-cache:https://registry.npmjs.org/typescript/-/typescript-6.0.2.tgz' }
    const index = [
      '',
      indexLine(other),
      'cut short',
      indexLine({ ...stored, key: `make-fetch-happen:request-cache:${tarball('features', '0.15.3')}` }),
    ]
    expect(cachedTarballs(index.join('\n')).map((entry) => entry.url)).toEqual([tarball('features', '0.15.3')])
  })

  it('reads nothing from an empty file', () => {
    expect(cachedTarballs('')).toEqual([])
  })
})
