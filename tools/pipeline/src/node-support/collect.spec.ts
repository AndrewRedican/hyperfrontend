import { after as afterAll } from 'node:test'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { cleanupWorkspaces, createWorkspace, publishableProject } from '../compatibility-matrix/__test-utils__/fixtures'
import { builtinOf, collectApplications, collectPackages, readPins } from './collect'

afterAll(() => {
  cleanupWorkspaces()
})

describe('builtinOf', () => {
  it.each([
    ["import { readFileSync } from 'node:fs'", 'node:fs'],
    ['} from "node:path"', 'node:path'],
    ["export { join } from 'node:path/posix'", 'node:path/posix'],
    ["import 'node:test'", 'node:test'],
    ["const os = require('node:os')", 'node:os'],
    ["  const { webcrypto } = await import('node:crypto')", 'node:crypto'],
    [" * import { readFileSync } from 'node:fs'", null],
    ["// import 'node:fs'", null],
    ["import { join } from './path'", null],
    ["const text = 'node:fs is a built-in'", null],
  ])('reads %s', (line, module) => {
    expect(builtinOf(line)).toBe(module)
  })
})

describe('collectPackages', () => {
  it('reads each named library with its floor, its command, its first built-in and its first-party dependencies, sorted by name', () => {
    const root = createWorkspace(
      [
        {
          path: 'libs/reader',
          projectJson: publishableProject({ name: 'lib-reader' }),
          packageJson: {
            name: '@hyperfrontend/reader',
            engines: { node: '>=22.24.0' },
            dependencies: { '@hyperfrontend/strings': '1.0.0', rollup: '4.0.0' },
          },
        },
        {
          path: 'libs/cli',
          projectJson: publishableProject({ name: 'lib-cli' }),
          packageJson: {
            name: '@hyperfrontend/cli',
            bin: { cli: './bin/cli.js' },
            peerDependencies: { '@hyperfrontend/reader': '1.0.0', jsdom: '30.0.0' },
          },
        },
        {
          path: 'libs/strings',
          projectJson: publishableProject({ name: 'lib-strings' }),
          packageJson: { name: '@hyperfrontend/strings', engines: {} },
        },
        { path: 'libs/nameless', projectJson: publishableProject({ name: 'lib-nameless' }), packageJson: { version: '1.0.0' } },
        { path: 'libs/unpacked', projectJson: publishableProject({ name: 'lib-unpacked' }) },
      ],
      {
        'libs/reader/src/a/index.ts': "import { read } from '../deep/read'\nexport { read }\n",
        'libs/reader/src/deep/read.ts': "import type { Stats } from './stats'\nimport { readFileSync } from 'node:fs'\n",
        'libs/reader/src/zip.ts': "import { gunzipSync } from 'node:zlib'\n",
        'libs/strings/src/index.ts': 'export const EMPTY = ""\n',
        'libs/strings/src/index.spec.ts': "import { it } from 'node:test'\n",
        'libs/strings/src/types.d.ts': "import 'node:fs'\n",
        'libs/strings/src/README.md': "import { readFileSync } from 'node:fs'\n",
        'libs/strings/src/__test-utils__/files.ts': "import { readFileSync } from 'node:fs'\n",
      }
    )

    expect(collectPackages(root)).toEqual([
      {
        name: '@hyperfrontend/cli',
        manifest: 'libs/cli/package.json',
        engine: null,
        command: true,
        builtin: null,
        dependencies: ['@hyperfrontend/reader'],
      },
      {
        name: '@hyperfrontend/reader',
        manifest: 'libs/reader/package.json',
        engine: '>=22.24.0',
        command: false,
        builtin: { file: 'libs/reader/src/deep/read.ts', module: 'node:fs' },
        dependencies: ['@hyperfrontend/strings'],
      },
      {
        name: '@hyperfrontend/strings',
        manifest: 'libs/strings/package.json',
        engine: null,
        command: false,
        builtin: null,
        dependencies: [],
      },
    ])
  })
})

describe('collectApplications', () => {
  it('reads each manifest under the applications directory that declares a Node.js range, three directories down at most, sorted', () => {
    const root = createWorkspace([], {
      'apps/README.md': '# Applications\n',
      'apps/site/package.json': stringify({ name: 'site' }),
      'apps/site/node_modules/dependency/package.json': stringify({ engines: { node: '>=18' } }),
      'apps/.cache/kept/package.json': stringify({ engines: { node: '>=18' } }),
      'apps/demos/koi-pond/host/package.json': stringify({ engines: { node: '^22.24.0 || >=24.24.0' } }),
      'apps/demos/koi-pond/host/nested/package.json': stringify({ engines: { node: '>=18' } }),
      'apps/demos/clock/package.json': stringify({ engines: { node: '>=24.24.0' } }),
    })

    expect(collectApplications(root)).toEqual([
      { manifest: 'apps/demos/clock/package.json', engine: '>=24.24.0' },
      { manifest: 'apps/demos/koi-pond/host/package.json', engine: '^22.24.0 || >=24.24.0' },
    ])
  })

  it('reads none from a workspace without an applications directory', () => {
    expect(collectApplications(createWorkspace([]))).toEqual([])
  })
})

describe('readPins', () => {
  it('reads the release of the version file, the range of the root manifest, the release of the development container and the default of the generators', () => {
    const root = createWorkspace([], {
      '.nvmrc': 'v24.24.0\n',
      'package.json': stringify({ engines: { node: '>=24.24.0' } }),
      '.devcontainer/devcontainer.json': stringify({
        features: { 'ghcr.io/devcontainers/features/git:1': {}, 'ghcr.io/devcontainers/features/node:1': { version: '24.24.0' } },
      }),
      'libs/workspace/src/generators/shared/node-floor.ts': "/** The default. */\nexport const DEFAULT_NODE_ENGINE = '>=22.24.0'\n",
    })

    expect(readPins(root)).toEqual({ pin: '24.24.0', engine: '>=24.24.0', container: '24.24.0', generated: '>=22.24.0' })
  })

  it('reads nothing where the four files are missing', () => {
    expect(readPins(createWorkspace([]))).toEqual({ pin: null, engine: null, container: null, generated: null })
  })

  it('reads no release from a development container that installs Node.js without naming one, and a version file without the prefix', () => {
    const root = createWorkspace([], {
      '.nvmrc': '24.24.0',
      'package.json': stringify({ name: '@hyperfrontend/monorepo' }),
      '.devcontainer/devcontainer.json': stringify({ features: { 'ghcr.io/devcontainers/features/node:1': {} } }),
      'libs/workspace/src/generators/shared/node-floor.ts': 'export const DEFAULT_NPM_ENGINE = 8\n',
    })

    expect(readPins(root)).toEqual({ pin: '24.24.0', engine: null, container: null, generated: null })
  })

  it('reads no release from a development container that does not install Node.js', () => {
    const root = createWorkspace([], {
      '.devcontainer/devcontainer.json': stringify({ features: { 'ghcr.io/devcontainers/features/git:1': {} } }),
    })

    expect(readPins(root).container).toBeNull()
  })
})
