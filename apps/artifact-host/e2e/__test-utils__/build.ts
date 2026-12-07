import type { ArtifactHostSettings } from '../../src/settings'
import { writeFileSync } from 'node:fs'
import { join, posix, relative, sep } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { captureStdio } from '@hyperfrontend/testing/process'

/** A build of the service, sealed with the settings it was given. */
export interface BuiltService {
  /** The directory the build wrote: the main, its manifests and nothing else. */
  readonly directory: string
  /** The digest of the build's release manifest, as its result line prints it. */
  readonly release: string
}

/** The project of the service, relative to the workspace root. */
const PROJECT = join('apps', 'artifact-host')

/** The project's name, which the build prints its result under. */
const PROJECT_NAME = 'service-artifact-host'

/** The entry whose executor builds every service, held as a name so that the specs reach it at run time and the project's graph gains no edge to it. */
const SERVICE_EXECUTOR = '@hyperfrontend/workspace/executors/service'

/** A project as the build reads it. */
interface BuildProject {
  /** Its directory, relative to the workspace root. */
  readonly root: string
}

/** What the executor is told of the build: where it writes and the settings it seals. */
interface BuildOptions {
  /** The directory the build writes, absolute. */
  readonly outputPath: string
  /** The settings the build seals and bundles in place of the project's own, relative to the workspace root. */
  readonly config: string
}

/** What the executor answers. */
interface BuildResult {
  /** Whether the build succeeded. */
  readonly success: boolean
}

/** What the build of a service is given: its output, and the workspace with the one project it builds. */
interface BuildContext {
  /** The workspace root, absolute. */
  readonly root: string
  /** The directory the command line started in. */
  readonly cwd: string
  /** The project built. */
  readonly projectName: string
  /** The target the build runs as. */
  readonly targetName: string
  /** The target's configuration. */
  readonly target: Readonly<Record<string, unknown>>
  /** The projects of the workspace, by name: here only the one built. */
  readonly projects: Readonly<Record<string, BuildProject>>
  /** The workspace configuration. */
  readonly configuration: Readonly<Record<string, unknown>>
}

/** The service executor, as far as the specs call it. */
interface ServiceExecutorModule {
  /** Builds the project the context names into the output directory. */
  readonly serviceExecutor: (options: BuildOptions, context: BuildContext) => Promise<BuildResult>
}

/**
 * Writes the configuration the service is built with: the one export the build and the built service read, typed as the service's own is.
 *
 * @param settingsModule - The module that declares the settings' type, relative to the configuration's directory.
 * @param settings - The immutable section.
 * @returns The module's source.
 */
function configSource(settingsModule: string, settings: ArtifactHostSettings): string {
  return [
    `import type { ArtifactHostSettings } from '${settingsModule}'`,
    '',
    `const immutable: ArtifactHostSettings = ${stringify(settings, null, 2)}`,
    '',
    'export default { immutable }',
    '',
  ].join('\n')
}

/**
 * Builds the service from its own sources, sealed with other settings, by the executor its `build` target runs.
 *
 * The settings are written to a file of the spec's and named by the executor's `config` option, since the production configuration names only
 * real issuers; the build seals that file and bundles it wherever the sources import the project's own.
 *
 * @param root - The workspace root.
 * @param directory - A directory inside the workspace that the build may fill: the settings are written to `service.config.ts`, the build to `build/`.
 * @param settings - The immutable section to seal.
 * @returns The directory the build wrote and the digest of its release.
 * @throws {Error} When the executor refuses or fails, with everything it wrote.
 */
export async function buildWithSettings(root: string, directory: string, settings: ArtifactHostSettings): Promise<BuiltService> {
  const config = join(directory, 'service.config.ts')
  const output = join(directory, 'build')
  const settingsModule = relative(directory, join(root, PROJECT, 'src', 'settings'))
    .split(sep)
    .join(posix.sep)
  writeFileSync(config, configSource(settingsModule, settings))
  const { serviceExecutor } = (await import(/* hf-graph: opaque */ SERVICE_EXECUTOR)) as ServiceExecutorModule
  const stdio = captureStdio()
  const { success } = await serviceExecutor(
    { outputPath: output, config: relative(root, config) },
    {
      root,
      cwd: root,
      projectName: PROJECT_NAME,
      targetName: 'build',
      target: {},
      projects: { [PROJECT_NAME]: { root: PROJECT } },
      configuration: {},
    }
  ).finally(() => stdio.restore())
  const release = / release=([0-9a-f]{64}) /.exec(stdio.stdout())?.[1]
  if (!success || release === undefined) {
    throw createError(`the service did not build:\n${stdio.stdout()}${stdio.stderr()}`)
  }
  return { directory: output, release }
}
