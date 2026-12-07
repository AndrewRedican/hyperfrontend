import type { ServicePlan } from './options-check'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { captureStdio } from '@hyperfrontend/testing/process'
import { bundleMain, mainDescriptor } from './bundle'
import { withSettingsRedirect } from './settings-redirect'

/** A service whose sources import the project's settings in every spelling, and settings elsewhere that import a module of their own. */
const TREE = {
  'tsconfig.json': stringify({
    compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, skipLibCheck: true, rootDir: '.' },
    include: ['apps/hello/src/**/*.ts', 'apps/hello/*.ts'],
  }),
  'apps/hello/service.config.ts': "export default { immutable: { origin: 'project' } }\n",
  'apps/hello/settings.ts': "export { default as settings } from './service.config.ts'\n",
  'apps/hello/src/main.ts': [
    "import config from '../service.config'",
    "import { settings } from '../settings'",
    "import { nested } from './routes/nested'",
    'console.log(JSON.stringify([config.immutable, settings.immutable, nested]))',
    '',
  ].join('\n'),
  'apps/hello/src/routes/nested.ts': "import config from '../../service.config.ts'\nexport const nested = config.immutable\n",
  'configs/origin.ts': "export const origin = 'named'\n",
  'configs/hello.ts': "import { origin } from './origin'\nexport default { immutable: { origin } }\n",
}

/**
 * The plan of a build of the service in a workspace, written to its own output directory.
 *
 * @param root - The workspace
 * @param configFile - The settings the build is given, from the workspace root
 * @param output - The output directory, from the workspace root
 * @returns Every path the build reads and writes, absolute
 */
function planOf(root: string, configFile: string, output: string): ServicePlan {
  const projectRoot = join(root, 'apps', 'hello')
  return {
    project: 'hello',
    task: 'hello:build',
    workspaceRoot: root,
    projectRoot,
    sourceRoot: join(projectRoot, 'src'),
    entry: join(projectRoot, 'src', 'main.ts'),
    configFile: join(root, configFile),
    tsConfigPath: join(root, 'tsconfig.json'),
    outputPath: join(root, output),
    assets: [],
  }
}

/**
 * Bundles the service through the builder's worker with the settings of a plan, and runs the main it wrote.
 *
 * @param plan - Where the build reads the service and writes the main
 * @returns The settings each import gave, as the main prints them
 */
async function bundledSettings(plan: ServicePlan): Promise<unknown> {
  // why: the compiler's diagnostics of the fixture, such as an import that ends in .ts, are the fixture's and not what is checked
  const stdio = captureStdio()
  try {
    await withSettingsRedirect(plan, (execArgv) => bundleMain(mainDescriptor(plan, ''), 'service:hello', execArgv))
  } finally {
    stdio.restore()
  }
  return parse(execFileSync(process.execPath, [join(plan.outputPath, 'main.cjs')], { encoding: 'utf8' }))
}

describe('bundling a service through the builder worker', () => {
  let workspace: ReturnType<typeof createTempDir> | undefined
  let named: unknown
  let own: unknown

  // why: two real bundles through the builder worker took 22 s on a Linux runner and past 30 s on a Windows one, so the hook gets a bound of its own above the per-test default
  before(
    async () => {
      workspace = createTempDir({ prefix: 'service-settings-bundle-', tree: TREE })
      named = await bundledSettings(planOf(workspace.path, 'configs/hello.ts', 'dist/named'))
      own = await bundledSettings(planOf(workspace.path, 'apps/hello/service.config.ts', 'dist/own'))
    },
    { timeout: 120_000 }
  )

  after(() => workspace?.remove())

  it('gives every import of the project settings the named ones, which resolve their own imports where they are', () => {
    expect(named).toEqual([{ origin: 'named' }, { origin: 'named' }, { origin: 'named' }])
  })

  it("gives every import the project's own settings when none are named", () => {
    expect(own).toEqual([{ origin: 'project' }, { origin: 'project' }, { origin: 'project' }])
  })
})
