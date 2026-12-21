/**
 * Where the options after the targets of `run-many` and `affected` reach, read before any task
 * starts: each task asked for receives them all. A task that runs an executor takes only the
 * options its schema declares, so one it does not declare refuses the whole run. A task that runs
 * commands hands them on as written, and whether its commands take them cannot be known, so those
 * tasks are only named.
 *
 * @module runner/reach
 */

import type { ResolvedProject } from './context'
import type { WorkspaceConfiguration } from './contract'
import type { ExecutorSchema } from './executors'
import type { ResolvedTarget } from './targets'
import { join } from 'node:path'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { readJson } from '../graph/json'
import { RUN_COMMANDS } from '../graph/model'
import { discoverProjects, listFiles } from '../graph/workspace'
import { RESERVED, SETTABLE } from './commands'
import { projectConfigurations } from './context'
import { locateExecutor } from './executors'
import { camelCase, parseOverrides, readFlag, typedOverrides, undeclaredOptions, undeclaredReason } from './overrides'
import { refusal } from './refusal'
import { executorOf, parseTaskId } from './targets'

/**
 * The options a task that runs commands hands on to them: every one but those that set the
 * target's own options, each named once as written.
 *
 * @param args - The arguments after the targets
 * @returns The options handed on, `--name`, in the order first written
 */
function handedOn(args: readonly string[]): string[] {
  const names = args.map((arg) => readFlag(arg).name).filter((name) => ![...SETTABLE, ...RESERVED].includes(camelCase(name)))
  return [...createSet(names)].map((name) => `--${name}`)
}

/**
 * Checks the options after the targets against every task asked for, before any of them starts.
 *
 * @param root - The workspace root, absolute
 * @param ids - The tasks asked for, `<project>:<target>`: the tasks the options are given to
 * @param args - The arguments after the targets, `--name=value` or `--name`
 * @returns The tasks that run commands and receive an option they hand on, in the order given; empty when no option is given
 * @throws {Error} When an executor's schema does not declare an option, or a value does not read as the type it declares
 *
 * @example An option a test executor declares, and one every linter receives as written
 * ```typescript
 * overridesReach(root, ['lib-core:test', 'lib-core:lint'], ['--coverageDirectory=tmp/coverage'])
 * // => ['lib-core:lint']: the test executor declares coverageDirectory; the lint command receives it as written
 * overridesReach(root, ['lib-core:test'], ['--dry-run'])
 * // throws: lib-core:test takes no --dry-run: its executor @hyperfrontend/workspace:test declares no such option
 * ```
 */
export function overridesReach(root: string, ids: readonly string[], args: readonly string[]): string[] {
  if (args.length === 0) return []
  const { options } = parseOverrides(args)
  const projects = discoverProjects(root, listFiles(root))
  const configurations = projectConfigurations(readJson<WorkspaceConfiguration>(join(root, 'hf.json')) ?? {}, projects)
  const schemas = createMap<string, ExecutorSchema>()
  const commands: string[] = []
  const reasons: string[] = []
  for (const id of ids) {
    const { project, target } = parseTaskId(id, projects)
    const executor = executorOf((configurations[project.name] as ResolvedProject).targets[target] as ResolvedTarget, id)
    if (executor === RUN_COMMANDS) {
      if (handedOn(args).length > 0) commands.push(id)
      continue
    }
    const schema = schemas.get(executor) ?? locateExecutor(root, projects, executor).schema
    schemas.set(executor, schema)
    const undeclared = undeclaredOptions(args, schema)
    if (undeclared.length > 0) reasons.push(undeclaredReason(id, executor, undeclared))
    else typedOverrides(options, schema)
  }
  if (reasons.length > 0) throw refusal(`${reasons.join('; ')}; no task was started`)
  return commands
}

/**
 * The warning for options handed on to commands as written.
 *
 * @param args - The arguments after the targets
 * @param commands - The tasks that run commands and receive them
 * @returns One line naming the options and the tasks
 *
 * @example Twenty-five linters receiving an option hf does not know
 * ```typescript
 * handedOnWarning(['--dry-run'], ['lib-a:lint', 'lib-b:lint'])
 * // => 'warning: --dry-run is handed as written to the commands of 2 tasks, which may not take it: lib-a:lint, lib-b:lint'
 * ```
 */
export function handedOnWarning(args: readonly string[], commands: readonly string[]): string {
  const options = handedOn(args)
  const verb = options.length === 1 ? 'is' : 'are'
  const tasks = commands.length === 1 ? '1 task' : `${commands.length} tasks`
  return `warning: ${options.join(', ')} ${verb} handed as written to the commands of ${tasks}, which may not take ${options.length === 1 ? 'it' : 'them'}: ${commands.join(', ')}`
}
