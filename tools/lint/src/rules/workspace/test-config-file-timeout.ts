/**
 * A project's `test.config.ts` gives its spec files a `fileTimeout`. Node bounds a test and never
 * a spec file, so a file whose tests passed but that left a child, a listener or a timer behind,
 * or whose thread is blocked in a synchronous call, holds the run until the task's own limit ends
 * it with nothing said about why. With the limit set, the file is ended and what held it is
 * named. The default export is read when it is an object literal or a `const` given one; a
 * configuration built any other way, or one that spreads another object, is left alone.
 *
 * @module rules/workspace/test-config-file-timeout
 */

import type { Node } from '@hyperfrontend/linter'
import type { Reference } from '@hyperfrontend/linter/helpers'
import { defineRule } from '@hyperfrontend/linter'
import { referenceOf, scopeAnalysisOf } from '@hyperfrontend/linter/helpers'

/** The member that bounds a spec file. */
const MEMBER = 'fileTimeout'

/**
 * The name a property of an object literal is written under.
 *
 * @param property - A property of the literal
 * @returns The name, or undefined for a key computed from anything but a literal
 */
function nameOf(property: Node): string | undefined {
  const key = property.key as Node
  if (key.kind === 'Literal') return key.value as string
  return property.computed === true ? undefined : (key.name as string)
}

export default defineRule<undefined, Node>({
  id: 'workspace/test-config-file-timeout',
  language: 'code',
  fixable: false,
  create(context) {
    const analysis = scopeAnalysisOf(context)
    /**
     * The object literal a default export stands for.
     *
     * @param exported - What the file exports by default
     * @returns The literal, or null when the export is neither one nor a variable initialised with one
     */
    const literalOf = (exported: Node): Node | null => {
      if (exported.kind === 'ObjectExpression') return exported
      if (exported.kind !== 'Identifier') return null
      // why: an identifier read as an expression always makes a reference, so only its resolution can be missing.
      const def = (referenceOf(analysis, exported) as Reference).resolved?.defs[0]
      const init = def?.kind === 'Variable' ? (def.node.init as Node | null | undefined) : null
      return init?.kind === 'ObjectExpression' ? init : null
    }
    return {
      ExportDefaultDeclaration(node) {
        const exported = node.declaration as Node
        const members = literalOf(exported)?.properties as readonly Node[] | undefined
        if (members === undefined || members.some((member) => member.kind === 'SpreadElement')) return
        if (members.some((member) => nameOf(member) === MEMBER)) return
        context.report({
          start: exported.start,
          end: exported.end,
          message: `Give this configuration a '${MEMBER}': Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, holds the run until the task's own limit.`,
        })
      },
    }
  },
})
