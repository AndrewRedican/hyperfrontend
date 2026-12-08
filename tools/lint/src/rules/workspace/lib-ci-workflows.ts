/**
 * Every publishable library is wired into continuous integration: the files the host description
 * asks of a library, and a coverage entry in the main pipeline definition. Read from the main
 * definition's raw text.
 *
 * @module rules/workspace/lib-ci-workflows
 */

import type { RuleContext, TextDocument } from '@hyperfrontend/linter'
import { existsSync } from 'node:fs'
import { basename, dirname, join, posix, relative, sep } from 'node:path'
import { defineRule } from '@hyperfrontend/linter'
import { positionAt } from '@hyperfrontend/linter/helpers'
import { HOST_LAYOUT } from '@hyperfrontend/pipeline/host'
import { readProjectFile, workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { publishableLibraries } from './shared/libraries.ts'

/**
 * The coverage flag of a library: its folder name, utilities suffixed `-utils`.
 *
 * @param path - The library's workspace-relative path
 * @returns The name the workflow uploads coverage under
 */
function coverageFlag(path: string): string {
  const parts = path.split(posix.sep)
  return parts.length >= 3 && parts[0] === 'libs' && parts[1] === 'utils' ? `${parts[2]}-utils` : parts[parts.length - 1]
}

export default defineRule<undefined, TextDocument>({
  id: 'workspace/lib-ci-workflows',
  language: 'text',
  fixable: false,
  create(context: RuleContext<undefined, TextDocument>) {
    const path = context.file.path
    const workspaceRoot = workspaceRootOf(dirname(path))
    if (workspaceRoot === null || relative(workspaceRoot, path).split(sep).join(posix.sep) !== HOST_LAYOUT.mainDefinition) return {}
    const definition = basename(HOST_LAYOUT.mainDefinition)
    return {
      document(node) {
        const endPosition = positionAt(context.file.lines, node.end)
        const whole = {
          start: node.start,
          end: node.end,
          at: { line: 1, column: 1, endLine: endPosition.line, endColumn: endPosition.column },
        }
        const report = (message: string): void => context.report({ ...whole, message })
        for (const library of publishableLibraries(workspaceRoot)) {
          const projectName = readProjectFile(library.directory)?.name
          const name = typeof projectName === 'string' ? projectName : `lib-${basename(library.directory)}`
          const flag = coverageFlag(library.path)
          for (const file of HOST_LAYOUT.libraryFiles(name, library.path)) {
            if (!existsSync(join(workspaceRoot, file.path)))
              report(`Publishable library '${name}' (${library.path}) is missing status workflow. Create: ${file.path}`)
          }
          const entry = HOST_LAYOUT.coverageEntry(flag, library.path)
          if (!context.file.text.includes(entry))
            report(`Publishable library '${name}' (${library.path}) is missing coverage entry in ${definition}. Add: ${entry}`)
        }
      },
    }
  },
})
