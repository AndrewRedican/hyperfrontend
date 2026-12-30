import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { DEPENDENCY_CLAIMS, DEPENDENCY_MENTIONS } from './__test-utils__/source-readme-cases.ts'
import { createSourceReadmeWorkspace } from './__test-utils__/source-readme-workspace.ts'
import rule from './lib-readme-dependency-claims.ts'

const workspace = createSourceReadmeWorkspace()
const PUB = workspace.file('libs/pub/README.md')

/**
 * The report a claim is given in a package that installs the named packages.
 *
 * @param claim - The claim as a reader sees it
 * @param installs - What installing the package installs, as the message lists it
 * @returns The report's message
 */
const claimed = (claim: string, installs: readonly string[]): string =>
  `"${claim}" says the package has no dependencies, but installing it installs ${installs.map((name) => `\`${name}\``).join(', ')}. Say what it depends on, or remove the claim.`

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

const PUB_INSTALLS = ['left-out', 'typescript', 'peer-dep', 'react (peer)']
const CLAIM = 'Zero dependencies.\n'
const SPLIT_CLAIM = '**Zero** dependencies, by design.\n'
const ACROSS_HTML = 'Zero <b>dependencies</b> to install.\n'
const OVERLAPPING = 'It installs no dependencies at all.\n'
const NONE_SECTION = '# pub\n\n## Dependencies\n\nNone.\n\n- None of these.\n'
const NONE_ROW = '| Field | Value |\n| --- | --- |\n| Dependencies | None |\n| Runtime dependencies | tslib |\n'
const NONE_ELSEWHERE = '# pub\n\n## Usage\n\nNone of it needs setup.\n'

testRule(rule, {
  valid: [
    ...DEPENDENCY_MENTIONS.map((text) => ({ name: `allows "${text}"`, path: PUB, text: `${text}\n` })),
    {
      name: 'allows a claim in a package whose build bundles every dependency',
      path: workspace.file('libs/self-contained/README.md'),
      text: CLAIM,
    },
    { name: 'allows a claim in a package without a manifest', path: workspace.file('libs/bare/README.md'), text: CLAIM },
    { name: 'allows a claim in a package that declares no dependency', path: workspace.file('libs/flat/README.md'), text: CLAIM },
    { name: 'ignores a library that does not publish', path: workspace.file('libs/utils/README.md'), text: CLAIM },
    { name: 'ignores a changelog', path: workspace.file('libs/pub/CHANGELOG.md'), text: CLAIM },
    { name: 'ignores a file outside every project', path: workspace.file('notes/README.md'), text: CLAIM },
    { name: 'ignores Markdown under another extension', path: workspace.file('libs/pub/README.markdown'), text: CLAIM },
    { name: 'allows "None" under a heading that is not about dependencies', path: PUB, text: NONE_ELSEWHERE },
  ],
  invalid: [
    ...DEPENDENCY_CLAIMS.map(({ text, phrase }) => ({
      name: `reports the claim "${phrase}"`,
      path: PUB,
      text: `${text}\n`,
      errors: [{ message: claimed(phrase, PUB_INSTALLS), ...at(text, phrase) }],
    })),
    {
      name: 'reports a claim split by emphasis over its paragraph',
      path: PUB,
      text: SPLIT_CLAIM,
      errors: [{ message: claimed('Zero dependencies', PUB_INSTALLS), line: 1, column: 1 }],
    },
    {
      name: 'reports a claim across inline HTML over its paragraph',
      path: PUB,
      text: ACROSS_HTML,
      errors: [{ message: claimed('Zero dependencies', PUB_INSTALLS), line: 1, column: 1 }],
    },
    {
      name: 'reports overlapping phrasings of one claim once',
      path: PUB,
      text: OVERLAPPING,
      errors: [{ message: claimed('installs no dependencies', PUB_INSTALLS), ...at(OVERLAPPING, 'installs no dependencies') }],
    },
    {
      name: 'reports "None" opening the paragraph of a dependencies section, not a list item there',
      path: PUB,
      text: NONE_SECTION,
      errors: [{ message: claimed('None', PUB_INSTALLS), ...at(NONE_SECTION, 'None.') }],
    },
    {
      name: 'reports a table row that answers dependencies with none',
      path: PUB,
      text: NONE_ROW,
      errors: [{ message: claimed('None', PUB_INSTALLS), ...at(NONE_ROW, 'None |') }],
    },
    {
      name: "reports a claim in a package whose build keeps the workspace's own packages external",
      path: workspace.file('libs/keeps/docs/overview.md'),
      text: CLAIM,
      errors: [{ message: claimed('Zero dependencies', ['@scope/utils']), line: 1, column: 1 }],
    },
    {
      name: 'reports a claim in a package whose build sets no options',
      path: workspace.file('libs/plain/README.md'),
      text: CLAIM,
      errors: [{ message: claimed('Zero dependencies', ['tslib', 'ghost']), line: 1, column: 1 }],
    },
  ],
})

describe('workspace/lib-readme-dependency-claims', () => {
  it('removes the disposable workspace', () => {
    workspace.remove()
    expect(true).toBe(true)
  })
})
