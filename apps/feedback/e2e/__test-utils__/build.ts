import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { captureStdio } from '@hyperfrontend/testing/process'

/** A build of the service. */
export interface BuiltService {
  /** The directory the build wrote: the main, its manifests and nothing else. */
  readonly directory: string
  /** The digest of the build's release manifest, as its result line prints it. */
  readonly release: string
}

/** The project of the service, relative to the workspace root. */
const PROJECT = join('apps', 'feedback')

/** The project's name, which the build prints its result under. */
const PROJECT_NAME = 'service-feedback'

/** The entry whose executor builds every service, held as a name so that the specs reach it at run time and the project's graph gains no edge to it. */
const SERVICE_EXECUTOR = '@hyperfrontend/workspace/executors/service'

/** A project as the build reads it. */
interface BuildProject {
  /** Its directory, relative to the workspace root. */
  readonly root: string
}

/** What the executor is told of the build. */
interface BuildOptions {
  /** The directory the build writes, absolute. */
  readonly outputPath: string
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
 * Builds the service from its own sources, with the settings it is deployed with, by the executor its `build` target runs.
 *
 * @param root - The workspace root.
 * @param output - The directory the build writes, inside the workspace.
 * @returns The directory the build wrote and the digest of its release.
 * @throws {Error} When the executor refuses or fails, with everything it wrote.
 */
export async function buildService(root: string, output: string): Promise<BuiltService> {
  const { serviceExecutor } = (await import(/* hf-graph: opaque */ SERVICE_EXECUTOR)) as ServiceExecutorModule
  const stdio = captureStdio()
  const { success } = await serviceExecutor(
    { outputPath: output },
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
