import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createTempDir } from '@hyperfrontend/testing/fs'
import rule from './no-host-outside-adapter.ts'

const workspace = createTempDir({ prefix: 'host-adapter-', tree: { 'hf.json': '{}\n' } })
const FILE = join(workspace.path, 'tools/a/src/a.ts')
const VIEW = join(workspace.path, 'apps/site/src/view.tsx')
const OPTIONS = { exceptions: ['tools/a/src/host/', 'apps/site/settings.ts'] }
const VARIABLE = "export const a = 'GITHUB_SHA'\n"
const VARIABLE_WHY = "'GITHUB_SHA' is a CI host's own variable"
const ADVICE = ': reach the host through an adapter, which takes it from the host description or the address model and hands it in.'

/**
 * Where a needle sits in a one-line text, as the reported range.
 *
 * @param text - The one line of the case
 * @param needle - What the report covers
 * @returns The line and columns of its first character and of the character after it
 */
function at(text: string, needle: string): { line: number; column: number; endLine: number; endColumn: number } {
  const column = text.indexOf(needle) + 1
  return { line: 1, column, endLine: 1, endColumn: column + needle.length }
}

/**
 * A case that reports one name at one node.
 *
 * @param name - The case's name
 * @param text - The file's text
 * @param node - The text of the node reported
 * @param why - The first part of the message
 * @param path - The file
 * @returns The case
 */
function reports(name: string, text: string, node: string, why: string, path: string = FILE) {
  return { name, path, text, options: OPTIONS, errors: [{ message: `${why}${ADVICE}`, ...at(text, node) }] }
}

testRule(rule, {
  valid: [
    { name: 'a string that names no host', path: FILE, text: "export const a = 'libs/a/src/index.ts'\n", options: OPTIONS },
    { name: "a repository's home", path: FILE, text: "export const a = 'https://github.com/o/r'\n", options: OPTIONS },
    { name: "a repository's clone address", path: FILE, text: "export const a = 'https://github.com/o/r.git'\n", options: OPTIONS },
    {
      name: 'a site a provider does not serve',
      path: FILE,
      text: "export const a = 'https://www.hyperfrontend.dev/blog'\n",
      options: OPTIONS,
    },
    { name: 'an address no URL parser reads', path: FILE, text: "export const a = 'https://['\n", options: OPTIONS },
    { name: 'a comment', path: FILE, text: '// note: GITHUB_SHA is read by the adapter\nexport const a = 1\n', options: OPTIONS },
    { name: "an import's source", path: FILE, text: "import { a } from './blob/a'\nexport { a }\n", options: OPTIONS },
    { name: 'a number', path: FILE, text: 'export const a = 1\n', options: OPTIONS },
    {
      name: 'a name that only contains a CI host variable prefix',
      path: FILE,
      text: "export const a = 'NOT_GITHUB_SHA'\n",
      options: OPTIONS,
    },
    { name: 'a word that only starts like a workflow command', path: FILE, text: "export const a = '::errors'\n", options: OPTIONS },
    {
      name: "a repository's home with a trailing slash",
      path: FILE,
      text: "export const a = 'https://github.com/o/r/'\n",
      options: OPTIONS,
    },
    {
      name: 'a file under an adapter directory',
      path: join(workspace.path, 'tools/a/src/host/github.ts'),
      text: "export const a = 'GITHUB_SHA'\n",
      options: OPTIONS,
    },
    {
      name: 'a file listed as an exception',
      path: join(workspace.path, 'apps/site/settings.ts'),
      text: "export const a = '.github/workflows/ci.yml'\n",
      options: OPTIONS,
    },
  ],
  invalid: [
    reports(
      'a CI host variable in a string',
      "export const a = process.env['GITHUB_SHA']\n",
      "'GITHUB_SHA'",
      "'GITHUB_SHA' is a CI host's own variable"
    ),
    reports(
      'a CI host variable as an identifier',
      'export const a = process.env.GITHUB_SHA\n',
      'GITHUB_SHA',
      "'GITHUB_SHA' is a CI host's own variable"
    ),
    reports(
      'a workflow command in a template',
      'export const a = (m: string) => `::error::${m}`\n',
      '`::error::${',
      "'::error' is a CI host's workflow command"
    ),
    reports(
      "a host's own directory",
      "export const a = '.github/workflows/ci.yml'\n",
      "'.github/workflows/ci.yml'",
      "'.github/' is a host's own directory"
    ),
    reports(
      "a page of a provider's interface",
      "export const a = 'https://api.github.com/repos/o/r'\n",
      "'https://api.github.com/repos/o/r'",
      "'https://api.github.com/repos/o/r' is a page of a repository host"
    ),
    reports(
      'a file a provider serves under a domain of its own',
      "export const a = 'https://raw.githubusercontent.com/o/r/main/a.ts'\n",
      "'https://raw.githubusercontent.com/o/r/main/a.ts'",
      "'https://raw.githubusercontent.com/o/r/main/a.ts' is a page of a repository host"
    ),
    reports(
      "a provider's path shape",
      'export const a = (base: string) => `${base}/blob/main/a.ts`\n',
      '}/blob/main/a.ts`',
      "'/blob/' is a repository host's path shape"
    ),
    reports(
      "a provider's page in JSX text",
      'export const a = <p>see https://github.com/o/r/pull/1</p>\n',
      'see https://github.com/o/r/pull/1',
      "'https://github.com/o/r/pull/1' is a page of a repository host",
      VIEW
    ),
    reports(
      'a file outside any workspace, which no exception reaches',
      VARIABLE,
      "'GITHUB_SHA'",
      VARIABLE_WHY,
      '/nowhere/tools/a/src/host/a.ts'
    ),
    {
      ...reports(
        'a file when no exception is configured',
        VARIABLE,
        "'GITHUB_SHA'",
        VARIABLE_WHY,
        join(workspace.path, 'tools/a/src/host/a.ts')
      ),
      options: undefined,
    },
  ],
})

describe('the disposable workspace', () => {
  it('is removed', () => {
    workspace.remove()
    expect(existsSync(workspace.path)).toBe(false)
  })
})
