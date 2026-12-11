import { testRule } from '@hyperfrontend/linter/testing'
import rule from './test-config-file-timeout.ts'

const message =
  "Give this configuration a 'fileTimeout': Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, holds the run until the task's own limit."

const PATH = '/root/libs/a/test.config.ts'

/**
 * The error a case's text gives at the last occurrence of a single-line span.
 *
 * @param text - The case's text
 * @param span - The reported text
 * @returns The expected error
 */
const at = (text: string, span: string): { message: string; line: number; column: number; endLine: number; endColumn: number } => {
  const before = text.slice(0, text.lastIndexOf(span)).split(/\r?\n/)
  const line = before.length
  const column = (before[line - 1] as string).length + 1
  return { message, line, column, endLine: line, endColumn: column + span.length }
}

const ENVIRONMENTS = "environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }]"

const named = `const config: TestConfig = { ${ENVIRONMENTS} }\nexport default config\n`
const inline = `export default { ${ENVIRONMENTS} }\n`
const computed = `const key = 'fileTimeout'\nexport default { ${ENVIRONMENTS}, [key]: 300_000 }\n`

testRule(rule, {
  valid: [
    {
      name: 'a configuration held in a const that sets the limit',
      path: PATH,
      text: `const config: TestConfig = { ${ENVIRONMENTS}, fileTimeout: 300_000 }\nexport default config\n`,
    },
    { name: 'an exported literal that sets the limit', path: PATH, text: `export default { ${ENVIRONMENTS}, fileTimeout: 300_000 }\n` },
    { name: 'the limit written under a quoted key', path: PATH, text: `export default { ${ENVIRONMENTS}, 'fileTimeout': 300_000 }\n` },
    { name: 'a configuration that spreads another, which may set it', path: PATH, text: `export default { ...base, ${ENVIRONMENTS} }\n` },
    { name: 'a configuration built by a call', path: PATH, text: `export default defineConfig({ ${ENVIRONMENTS} })\n` },
    { name: 'a variable given something other than a literal', path: PATH, text: 'const config = load()\nexport default config\n' },
    { name: 'a variable declared without a value', path: PATH, text: `let config\nconfig = { ${ENVIRONMENTS} }\nexport default config\n` },
    { name: 'a name another module declares', path: PATH, text: "import config from './base.ts'\nexport default config\n" },
    { name: 'a name nothing declares', path: PATH, text: 'export default config\n' },
    { name: 'a file with no default export', path: PATH, text: `export const config = { ${ENVIRONMENTS} }\n` },
  ],
  invalid: [
    { name: 'reports a configuration held in a const that sets no limit', path: PATH, text: named, errors: [at(named, 'config')] },
    { name: 'reports an exported literal that sets no limit', path: PATH, text: inline, errors: [at(inline, `{ ${ENVIRONMENTS} }`)] },
    {
      name: 'reports a literal whose only candidate is a key computed from a variable',
      path: PATH,
      text: computed,
      errors: [at(computed, `{ ${ENVIRONMENTS}, [key]: 300_000 }`)],
    },
  ],
})
