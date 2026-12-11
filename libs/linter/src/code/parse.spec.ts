import type { Node } from './model'
import { extname } from 'node:path'
import { describe, expect, it } from '@hyperfrontend/testing'
import { PARSE_CASES } from './__test-utils__/parse-cases'
import { serialise } from './__test-utils__/serialise'
import { parseCode, scan } from './parse'

describe('parseCode', () => {
  for (const { name, source, tree } of PARSE_CASES) {
    it(`parses ${name} as the reference parser does`, () => {
      const expected = tree.trimEnd()
      const parsed = parseCode(source, extname(name))
      expect(parsed.tree === null ? `error ${parsed.error?.message ?? ''}` : serialise(parsed.tree).join('\n')).toBe(expected)
    })
  }

  it('decodes legacy octal escapes and the digits 8 and 9 in a script', () => {
    const parsed = parseCode("'\\101\\8\\9\\0\\12\\477'", '.js', 'script')
    expect(((parsed.tree?.body as Node[])[0]?.expression as Node).value).toBe("A89\0\n'7")
  })

  it('leaves the invalid escapes of a tagged template uncooked in a script', () => {
    const parsed = parseCode('tag`\\8`', '.js', 'script')
    const template = ((parsed.tree?.body as Node[])[0]?.expression as Node).quasi as Node
    expect((template.quasis as Node[])[0]?.value).toEqual({ raw: '\\8', cooked: null })
  })

  it('sets every node parent', () => {
    const parsed = parseCode('const a = b.c\n', '.ts')
    const declaration = parsed.tree?.body?.[0 as keyof typeof parsed.tree.body] as unknown as {
      parent: unknown
      declarations: { parent: unknown }[]
    }
    expect([declaration.parent === parsed.tree, declaration.declarations[0].parent === declaration]).toEqual([true, true])
  })

  it('parses deeply nested parenthesised defaults without retrying each failed arrow function', () => {
    // why: a parser that retries each failed arrow function doubles its work at every level and never returns from forty, so the case ends at the file's time limit, which names it
    expect(parseCode(`x = ${'(a = '.repeat(40)}1${')'.repeat(40)}\n`, '.ts').error).toBeNull()
  })
})

describe('scan', () => {
  it('answers the tokens, comments and a parse verdict', () => {
    expect(scan('a // c\n', '.ts')).toEqual({
      tokens: [{ category: 'word', start: 0, end: 1 }],
      comments: [{ start: 2, end: 6, block: false }],
      error: null,
    })
  })

  it('names the error and where it was found', () => {
    expect(scan('const = 1\n', '.ts').error).toBe('Identifier expected. (6)')
  })
})
