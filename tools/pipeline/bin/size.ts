/**
 * The `size` task of a main run: measures the published tarball of the version a library's
 * manifest holds and answers the pipeline with one last line. Usage, from the workspace root:
 * `node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/size.ts <project> [--after-publish]
 * [--statistics=<origin>] [--registry=<origin>]`.
 *
 * @module bin/size
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { findUpwardWhere } from '@hyperfrontend/project-scope/core'
import { runSizeTask } from '../src/size/task'

/** The members of a project's files the task reads. */
interface Named {
  /** The project's or the package's name. */
  readonly name?: unknown
  /** The package's version. */
  readonly version?: unknown
}

// note: the directories a publishable library lives under
const LIBRARY_DIRECTORIES = ['libs', 'plugins', 'tools']

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'after-publish': { type: 'boolean', default: false },
    statistics: { type: 'string', default: 'https://stats.hyperfrontend.dev' },
    registry: { type: 'string', default: 'https://registry.npmjs.org' },
  },
})
const root = findUpwardWhere(process.cwd(), (directory) => existsSync(join(directory, 'hf.json')))
if (root === null) throw createError('run from inside the workspace: no hf.json above the working directory')
const project = positionals[0]
if (project === undefined) throw createError('name the project to measure')

/**
 * Finds the root of a project by its name, under the directories libraries live in.
 *
 * @param directory - A directory, workspace-relative.
 * @returns The project's root, or null where none below holds it.
 */
function projectRoot(directory: string): string | null {
  const here = join(root as string, directory)
  if (existsSync(join(here, 'project.json')) && (parse(readFileSync(join(here, 'project.json'), 'utf8')) as Named).name === project)
    return directory
  for (const entry of readdirSync(here, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
    const found = projectRoot(join(directory, entry.name))
    if (found !== null) return found
  }
  return null
}

const found =
  LIBRARY_DIRECTORIES.filter((directory) => existsSync(join(root, directory)))
    .map(projectRoot)
    .find((directory) => directory !== null) ?? null
if (found === null) throw createError(`no project is named ${project}`)
const manifest = parse(readFileSync(join(root, found, 'package.json'), 'utf8')) as Named

// why: tools/pipeline compiles as CommonJS, which rules out a top-level await; the promise prints the last line when it settles.
void runSizeTask(
  {
    name: String(manifest.name),
    version: String(manifest.version),
    projectRoot: found,
    statistics: values.statistics as string,
    registry: values.registry as string,
    afterPublish: values['after-publish'] === true,
  },
  {
    fetch: async (address) => {
      const response = await fetch(address)
      return { status: response.status, body: Buffer.from(await response.arrayBuffer()) }
    },
    sleep: (ms) => createPromise((resolve) => setTimeout(resolve, ms)),
    write: (path, text) => {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    },
  }
).then((line) => {
  process.stdout.write(`${line}\n`)
})
