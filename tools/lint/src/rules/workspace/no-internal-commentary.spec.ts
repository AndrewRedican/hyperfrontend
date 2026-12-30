import type { CommentaryKind } from './shared/internal-commentary.ts'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMENTARY, LEGITIMATE } from './__test-utils__/internal-commentary-cases.ts'
import { createMarkdownWorkspace } from './__test-utils__/markdown-workspace.ts'
import rule from './no-internal-commentary.ts'
import { ADVICE } from './shared/internal-commentary.ts'

const workspace = createMarkdownWorkspace()
workspace.write('tools/kit/project.json', '{ "name": "tool-kit", "projectType": "library" }')
const README = workspace.libraryFile('README.md')

/**
 * The message a phrase is reported with.
 *
 * @param phrase - The phrase as written
 * @param kind - Its kind
 * @returns The report's message
 */
const message = (phrase: string, kind: CommentaryKind): string => `"${phrase}" ${ADVICE[kind]}.`

/**
 * The 1-based line and column where a needle starts in a text.
 *
 * @param text - The case's text
 * @param needle - What to find
 * @returns Its line and column
 */
const at = (text: string, needle: string): { line: number; column: number } => {
  const before = text.slice(0, text.indexOf(needle)).split(/\r?\n/)
  return { line: before.length, column: (before[before.length - 1] as string).length + 1 }
}

/**
 * One expected report of a phrase in a text.
 *
 * @param text - The case's text
 * @param phrase - The phrase reported
 * @param kind - Its kind
 * @returns The expected error
 */
const error = (text: string, phrase: string, kind: CommentaryKind) => ({ message: message(phrase, kind), ...at(text, phrase) })

const FENCE = "```ts\nconst options = {\n  trackDependencyChanges: true, // enable Phase 4\n  name: 'Phase 4',\n}\n```\n"
const SHELL = '```sh\n# Phase 2 setup\nnpm test # TODO: speed up\n```\n'
const BARE_FENCE = '```\n// Phase 6 notes\n```\n'
const LISTED_FENCE = '- Set it up:\n\n  ```js\n  /**\n   * Decision #7 picks the order.\n   */\n  ```\n'
const HEADINGS = '# pub\n\n## Future Executors\n\nText.\n\n## Locked per decision 4\n'
const LABELS = '- **D8**: Step order is fixed.\n- **E1a**: Empty staging refuses.\n- D8 names a shape here.\n'
const TABLE = '| Step | When  |\n| ---- | ----- |\n| one  | Phase 2 |\n'
const PATHS = 'See `_/plans/README.md` and [the plan](../../_/plans/a.md), or [p].\n\n[p]: _/plans/b.md\n'
const BREAK = 'First line  \nAs agreed, the second.\n'
const ENTITY = 'See Decision&#32;#38 for why.\n'

testRule(rule, {
  valid: [
    ...LEGITIMATE.map(({ name, text }) => ({ name, path: README, text: `${text}\n` })),
    { name: 'commentary quoted as inline code', path: README, text: 'The value `Decision #38` is a literal.\n' },
    { name: 'commentary in an HTML comment', path: README, text: '<!-- Decision #4 -->\n\nText.\n' },
    { name: 'commentary in an image description', path: README, text: '![Phase 2 diagram](x.png)\n' },
    { name: 'a URL that is not a planning path', path: README, text: '[docs](https://example.com/a_/b) and `a_b`.\n' },
    {
      name: 'a suppressed passage',
      path: README,
      text: '<!-- lint-disable-next-line workspace/no-internal-commentary -- quoted as an example -->\nLocked per Decision #38.\n',
    },
    { name: 'a changelog', path: workspace.libraryFile('CHANGELOG.md'), text: 'Locked per Decision #38.\n' },
    { name: 'an application README', path: workspace.appFile('README.md'), text: 'Locked per Decision #38.\n' },
    { name: 'a documentation directory', path: workspace.docsFile('notes.md'), text: 'Locked per Decision #38.\n' },
    { name: 'a root document', path: workspace.rootFile('NOTES.md'), text: 'Locked per Decision #38.\n' },
    { name: 'a file that is not Markdown', path: workspace.libraryFile('notes.txt'), text: 'Phase 4.\n' },
    { name: 'a file outside any workspace', path: join(tmpdir(), 'no-workspace-here', 'README.md'), text: 'Phase 4.\n' },
  ],
  invalid: [
    ...COMMENTARY.map(({ name, text, phrase, kind }) => ({
      name,
      path: README,
      text: `${text}\n`,
      errors: [
        { message: message(phrase, kind), line: 1, column: text.indexOf(phrase) + 1, endColumn: text.indexOf(phrase) + phrase.length + 1 },
      ],
    })),
    {
      name: 'commentary in a private library',
      path: workspace.internalFile('README.md'),
      text: 'Phase 4.\n',
      errors: [error('Phase 4.\n', 'Phase 4', 'plan')],
    },
    {
      name: 'commentary in a tool',
      path: join(workspace.root, 'tools', 'kit', 'README.md'),
      text: 'Phase 4.\n',
      errors: [error('Phase 4.\n', 'Phase 4', 'plan')],
    },
    {
      name: 'commentary in a nested README',
      path: workspace.nestedFile('README.md'),
      text: 'Phase 4.\n',
      errors: [error('Phase 4.\n', 'Phase 4', 'plan')],
    },
    {
      name: 'a heading that holds plans, and one that holds a phrase',
      path: README,
      text: HEADINGS,
      errors: [error(HEADINGS, 'Future Executors', 'plan'), error(HEADINGS, 'Locked per decision', 'decision')],
    },
    {
      name: 'list items labelled with decision identifiers',
      path: README,
      text: LABELS,
      errors: [error(LABELS, 'D8', 'decision'), error(LABELS, 'E1a', 'decision')],
    },
    { name: 'a table cell', path: README, text: TABLE, errors: [error(TABLE, 'Phase 2', 'plan')] },
    {
      name: 'planning paths in inline code, a link and a definition',
      path: README,
      text: PATHS,
      errors: [
        error(PATHS, '_/plans/README.md', 'insider'),
        error(PATHS, '../../_/plans/a.md', 'insider'),
        error(PATHS, '_/plans/b.md', 'insider'),
      ],
    },
    {
      name: 'a comment in fenced code, but not a string or a TODO placeholder',
      path: README,
      text: FENCE,
      errors: [error(FENCE, 'Phase 4', 'plan')],
    },
    { name: 'a hash comment in a shell fence', path: README, text: SHELL, errors: [error(SHELL, 'Phase 2', 'plan')] },
    { name: 'a comment in a fence that names no language', path: README, text: BARE_FENCE, errors: [error(BARE_FENCE, 'Phase 6', 'plan')] },
    {
      name: 'a documentation comment in a fence inside a list',
      path: README,
      text: LISTED_FENCE,
      errors: [error(LISTED_FENCE, 'Decision #7', 'decision')],
    },
    { name: 'a phrase after a hard break', path: README, text: BREAK, errors: [error(BREAK, 'As agreed', 'agreement')] },
    {
      name: 'a phrase the source spells differently, over its paragraph',
      path: README,
      text: ENTITY,
      errors: [{ message: message('Decision #38', 'decision'), line: 1, column: 1, endLine: 1, endColumn: ENTITY.length }],
    },
  ],
})

describe('the disposable workspace', () => {
  it('is removed once the cases have run', () => {
    workspace.remove()
    expect(existsSync(workspace.root)).toBe(false)
  })
})
