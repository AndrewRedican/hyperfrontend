import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { ADDRESS, INTERNAL_READMES, MARKUP, OUT_OF_SCOPE, SHIELD, SUBMODULE_READMES } from './__test-utils__/source-readme-cases.ts'
import { createSourceReadmeWorkspace } from './__test-utils__/source-readme-workspace.ts'
import rule from './lib-submodule-readme-length.ts'

const workspace = createSourceReadmeWorkspace()
const QUEUE = workspace.file('libs/pub/src/lib/queue/README.md')

/**
 * The report a README past its bound is given.
 *
 * @param called - What the README is called: a sub-module or a source-folder README
 * @param words - The words of prose it holds
 * @param bound - The configured bound
 * @returns The report's message
 */
const tooLong = (called: string, words: number, bound: number): string =>
  `This ${called} holds ${words} words of prose, more than the ${bound} it may hold. Cut what the API reference, ARCHITECTURE.md or a guide already says, and move per-symbol detail into the JSDoc the reference renders. A README whose length is earned gets a bound of its own in the project's lint config, with the reason.`

const UNCONFIGURED =
  "This rule checks nothing without its 'maxProseWords' option: the most words of prose a README under a library's sources may hold."

const UNTITLED = 'Prose before any title, then [`a link`](#a) and more words here.\n\n## Later\n'

testRule(rule, {
  valid: [
    ...SUBMODULE_READMES.map(({ name, path }) => ({
      name: `allows ${name} at its bound`,
      path: workspace.file(path),
      text: ADDRESS,
      options: { maxProseWords: 81 },
    })),
    ...INTERNAL_READMES.map(({ name, path }) => ({
      name: `allows ${name} at its bound`,
      path: workspace.file(path),
      text: ADDRESS,
      options: { maxProseWords: 81 },
    })),
    ...OUT_OF_SCOPE.map(({ name, path }) => ({
      name: `ignores ${name}`,
      path: workspace.file(path),
      text: ADDRESS,
      options: { maxProseWords: 1 },
    })),
    { name: 'counts no word of fenced code', path: QUEUE, text: SHIELD, options: { maxProseWords: 44 } },
    {
      name: 'counts only the prose of headings, tables, images, HTML and definitions aside',
      path: QUEUE,
      text: MARKUP,
      options: { maxProseWords: 15 },
    },
  ],
  invalid: [
    {
      name: 'reports a sub-module README past its bound over its title',
      path: QUEUE,
      text: ADDRESS,
      options: { maxProseWords: 80 },
      errors: [{ message: tooLong('sub-module README', 81, 80), line: 1, column: 1, endLine: 1, endColumn: 10 }],
    },
    {
      name: "reports an isomorphic package's shared README as a sub-module README",
      path: workspace.file('libs/pub/src/channel/README.md'),
      text: ADDRESS,
      options: { maxProseWords: 80 },
      errors: [{ message: tooLong('sub-module README', 81, 80), line: 1, column: 1 }],
    },
    {
      name: 'reports a source-folder README past its bound',
      path: workspace.file('libs/pub/src/lib/README.md'),
      text: ADDRESS,
      options: { maxProseWords: 80 },
      errors: [{ message: tooLong('source-folder README', 81, 80), line: 1, column: 1 }],
    },
    {
      name: 'counts inline code as one word and every container of prose',
      path: QUEUE,
      text: MARKUP,
      options: { maxProseWords: 14 },
      errors: [{ message: tooLong('sub-module README', 15, 14), line: 1, column: 1 }],
    },
    {
      name: 'reports a README without a title over its first line',
      path: QUEUE,
      text: UNTITLED,
      options: { maxProseWords: 5 },
      errors: [{ message: tooLong('sub-module README', 10, 5), line: 1, column: 1, endLine: 1, endColumn: UNTITLED.indexOf('\n') + 1 }],
    },
    {
      name: 'reports a configuration without the bound',
      path: QUEUE,
      text: ADDRESS,
      errors: [{ message: UNCONFIGURED, line: 1, column: 1 }],
    },
    {
      name: 'reports a bound that is not a positive whole number',
      path: QUEUE,
      text: ADDRESS,
      options: { maxProseWords: 1.5 },
      errors: [{ message: UNCONFIGURED, line: 1, column: 1 }],
    },
    {
      name: 'reports a bound of zero',
      path: QUEUE,
      text: ADDRESS,
      options: { maxProseWords: 0 },
      errors: [{ message: UNCONFIGURED, line: 1, column: 1 }],
    },
  ],
})

describe('workspace/lib-submodule-readme-length', () => {
  it('removes the disposable workspace', () => {
    workspace.remove()
    expect(true).toBe(true)
  })
})
