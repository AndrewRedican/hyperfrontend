/**
 * A published library's documentation comments carry no maintainer commentary. The API reference
 * renders every JSDoc block of a package's source, so a reference to an internal decision, a plan
 * or phase, an agreement or a working note there is published as surely as one in a README.
 *
 * @module rules/workspace/jsdoc-no-internal-commentary
 */

import type { Node, RuleContext } from '@hyperfrontend/linter'
import { dirname, relative, sep } from 'node:path'
import { defineRule } from '@hyperfrontend/linter'
import { isPublishableLibrary, projectRootOf, workspaceRootOf } from '@hyperfrontend/workspace/lint'
import { ADVICE, findCommentary } from './shared/internal-commentary.ts'

/** Path segments that mark a file as a test or test support, whose comments are never published. */
const UNPUBLISHED = ['__test-utils__', '__tests__', '__mocks__']

/**
 * Whether the rule reads this file: a source file of a publishable library, not a spec.
 *
 * @param path - The file's path
 * @returns True when the file's comments reach the API reference
 * @example
 * isPublishedSource('/repo/libs/versioning/src/bin/cz.ts') // true
 */
function isPublishedSource(path: string): boolean {
  if (/\.(?:spec|test)\.[cm]?[jt]sx?$/.test(path)) return false
  const root = workspaceRootOf(dirname(path))
  const project = projectRootOf(dirname(path))
  if (root === null || project === null) return false
  const segments = relative(project, path).split(sep)
  if (segments[0] !== 'src' || segments.some((segment) => UNPUBLISHED.includes(segment))) return false
  return relative(root, project).split(sep)[0] === 'libs' && isPublishableLibrary(project)
}

export default defineRule<undefined, Node>({
  id: 'workspace/jsdoc-no-internal-commentary',
  language: 'code',
  fixable: false,
  create(context: RuleContext<undefined, Node>) {
    if (!isPublishedSource(context.file.path)) return {}
    const source = context.file.text
    return {
      Program() {
        for (const comment of context.file.comments) {
          // why: only a documentation block reaches the reference; a line comment stays in the source
          if (!comment.text.startsWith('*')) continue
          const prose = comment.text.replace(/\n[ \t]*\*[ \t]?/g, ' ')
          let reach = -1
          for (const match of findCommentary(prose, true)) {
            if (match.index < reach) continue
            reach = match.index + match.text.length
            const at = source.indexOf(match.text, comment.start)
            const inside = at !== -1 && at + match.text.length <= comment.end
            context.report({
              start: inside ? at : comment.start,
              end: inside ? at + match.text.length : comment.end,
              message: `"${match.text}" ${ADVICE[match.kind]}.`,
            })
          }
        }
      },
    }
  },
})
