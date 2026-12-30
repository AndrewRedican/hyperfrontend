import type { CommentaryKind } from './shared/internal-commentary.ts'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { testRule } from '@hyperfrontend/linter/testing'
import { describe, expect, it } from '@hyperfrontend/testing'
import { COMMENTARY, LEGITIMATE } from './__test-utils__/internal-commentary-cases.ts'
import { createMarkdownWorkspace } from './__test-utils__/markdown-workspace.ts'
import rule from './jsdoc-no-internal-commentary.ts'
import { ADVICE } from './shared/internal-commentary.ts'

const workspace = createMarkdownWorkspace()
const SOURCE = workspace.libraryFile('src/steps.ts')

/**
 * The message a phrase is reported with.
 *
 * @param phrase - The phrase as written
 * @param kind - Its kind
 * @returns The report's message
 */
const message = (phrase: string, kind: CommentaryKind): string => `"${phrase}" ${ADVICE[kind]}.`

/**
 * A documented declaration whose comment holds a text.
 *
 * @param text - The comment's prose
 * @returns The source
 */
const documented = (text: string): string => `/** ${text} */\nexport const value = 1\n`

const WRAPPED = '/**\n * Applies the rules (matches locked\n * decision D3) in order.\n */\nexport const order = 1\n'
const SPLIT = '/**\n * The order is locked per\n * Decision #4 and stays.\n */\nexport const kept = 1\n'
const LINES = '// Phase 4 turns this on\n/* Phase 5, in a plain block */\nexport const quiet = 1\n'
const TODO = '/** Reads the file. TODO: stream it. */\nexport const read = 1\n'

testRule(rule, {
  valid: [
    ...LEGITIMATE.map(({ name, text }) => ({ name, path: SOURCE, text: documented(text) })),
    { name: 'line comments and plain block comments', path: SOURCE, text: LINES },
    { name: 'a TODO, which no-todo-comments reports', path: SOURCE, text: TODO },
    { name: 'a spec', path: workspace.libraryFile('src/steps.spec.ts'), text: documented('Phase 4.') },
    { name: 'test support', path: workspace.libraryFile('src/__test-utils__/make.ts'), text: documented('Phase 4.') },
    { name: 'a file outside the sources', path: workspace.libraryFile('test.config.ts'), text: documented('Phase 4.') },
    { name: 'a library that is not published', path: workspace.internalFile('src/a.ts'), text: documented('Phase 4.') },
    { name: 'an application', path: workspace.appFile('src/a.ts'), text: documented('Phase 4.') },
    { name: 'a file in no project', path: workspace.rootFile('a.ts'), text: documented('Phase 4.') },
    { name: 'a file outside any workspace', path: join(tmpdir(), 'no-workspace-here', 'src', 'a.ts'), text: documented('Phase 4.') },
  ],
  invalid: [
    ...COMMENTARY.filter(({ kind, phrase }) => !(kind === 'agent' && phrase === 'TODO')).map(({ name, text, phrase, kind }) => ({
      name,
      path: SOURCE,
      text: documented(text),
      errors: [{ message: message(phrase, kind), line: 1, column: documented(text).indexOf(phrase) + 1 }],
    })),
    {
      name: 'a phrase on one line of a wrapped comment',
      path: SOURCE,
      text: WRAPPED,
      errors: [{ message: message('decision D3', 'decision'), line: 3, column: 4 }],
    },
    {
      name: 'a phrase split across lines, over the whole comment',
      path: SOURCE,
      text: SPLIT,
      errors: [{ message: message('locked per Decision', 'decision'), line: 1, column: 1, endLine: 4, endColumn: 4 }],
    },
  ],
})

describe('the disposable workspace', () => {
  it('is removed once the cases have run', () => {
    workspace.remove()
    expect(existsSync(workspace.root)).toBe(false)
  })
})
