import { describe, expect, it } from 'vitest'
import { commentRanges, importTranslator, inFences, insideAny } from './runtime-imports'

const PKG = '@hyperfrontend/network-protocol'

const translate = importTranslator([
  [
    { runtime: 'browser', importPath: `${PKG}/browser/channel` },
    { runtime: 'node', importPath: `${PKG}/node/channel` },
  ],
  [
    { runtime: 'browser', importPath: `${PKG}/browser` },
    { runtime: 'node', importPath: `${PKG}/node` },
  ],
  [{ runtime: 'browser', importPath: `${PKG}/browser/only` }],
])

describe('importTranslator', () => {
  it('rewrites every platform specifier of a mirrored entry to the runtime asked for, in any quotes', () => {
    const code = `import { createChannel } from '${PKG}/browser/channel'\nconst b = require("${PKG}/browser")\nawait import(\`${PKG}/node/channel\`)`
    expect(translate(code, 'node')).toBe(
      `import { createChannel } from '${PKG}/node/channel'\nconst b = require("${PKG}/node")\nawait import(\`${PKG}/node/channel\`)`
    )
  })

  it('matches a specifier whole, leaving a deeper or a longer path alone', () => {
    const code = `'${PKG}/browser/channel/deep' '${PKG}/browserish' 'x${PKG}/browser' '${PKG}/browser.js'`
    expect(translate(code, 'node')).toBe(code)
  })

  it('leaves an entry point the runtime has no counterpart of, and a runtime no entry names', () => {
    expect([translate(`'${PKG}/browser/only'`, 'node'), translate(`'${PKG}/browser'`, 'webWorker')]).toEqual([
      `'${PKG}/browser/only'`,
      `'${PKG}/browser'`,
    ])
  })

  it('keeps a specifier inside a line or block comment, which is prose about a path rather than an import', () => {
    const code = `import { a } from '${PKG}/browser'\n// in Node.js, import the same names from '${PKG}/browser'\n/* or '${PKG}/browser' */`
    expect(translate(code, 'node')).toBe(
      `import { a } from '${PKG}/node'\n// in Node.js, import the same names from '${PKG}/browser'\n/* or '${PKG}/browser' */`
    )
  })

  it('keeps a specifier at an offset the caller names, whatever the text holds', () => {
    expect(translate(`'${PKG}/browser'`, 'node', (index) => index === 1)).toBe(`'${PKG}/browser'`)
  })

  it('returns the text itself for a package with no mirrored entry', () => {
    expect(importTranslator([])(`'${PKG}/browser'`, 'node')).toBe(`'${PKG}/browser'`)
  })
})

describe('commentRanges', () => {
  it('finds line and block comments outside strings, an unclosed one running to the end', () => {
    const code = `const url = 'https://x//y' // note\nconst t = \`a // b\` /* c */ "d\\"//e" /* open`
    expect(commentRanges(code).map(([start, end]) => code.slice(start, end))).toEqual(['// note', '/* c */', '/* open'])
  })

  it('ends a quoted string at its line, so an unclosed quote hides no comment after it', () => {
    const code = "it's\n// note"
    expect(commentRanges(code).map(([start, end]) => code.slice(start, end))).toEqual(['// note'])
  })

  it('tells an offset inside a comment from one outside', () => {
    const inside = insideAny([[2, 4]])
    expect([inside(1), inside(2), inside(3), inside(4)]).toEqual([false, true, true, false])
  })
})

describe('inFences', () => {
  it('rewrites fenced blocks alone, at the start, in the middle and in tildes, and leaves inline code and prose', () => {
    const markdown = '```ts\nimport a\n```\nUse `a` here.\n\n~~~js\nimport a\n~~~\nand a.'
    expect(inFences(markdown, (block) => block.replace('import a', 'import b'))).toBe(
      '```ts\nimport b\n```\nUse `a` here.\n\n~~~js\nimport b\n~~~\nand a.'
    )
  })
})
