import type { NormalizedOutputOptions, RenderedChunk } from 'rollup'
import { describe, expect, it } from '@hyperfrontend/testing'
import { createMinifyPlugin, minifyChunk } from './minify-plugin'

const output = (
  format: NormalizedOutputOptions['format'],
  sourcemap: NormalizedOutputOptions['sourcemap'] = false
): NormalizedOutputOptions => ({ format, sourcemap }) as NormalizedOutputOptions

const TOP_LEVEL = 'var answer = 42\nconsole.log(answer)'
const ES_MODULE = 'const longName = 1\nexport { longName as x }'

describe('minifyChunk', () => {
  it('keeps the top-level names of an iife chunk', async () => {
    expect(await minifyChunk(TOP_LEVEL, output('iife'))).toBe('var answer=42;console.log(answer);')
  })

  it('keeps the top-level names of a umd chunk', async () => {
    expect(await minifyChunk(TOP_LEVEL, output('umd'))).toBe('var answer=42;console.log(answer);')
  })

  it('treats the top level of a cjs chunk as its own scope', async () => {
    expect(await minifyChunk(TOP_LEVEL, output('cjs'))).toBe('console.log(42);')
  })

  it('minifies an es chunk as a module, mangling its top-level names', async () => {
    expect(await minifyChunk(ES_MODULE, output('es'))).toBe('const o=1;export{o as x};')
  })

  it('keeps the rendered chunk when it minifies to nothing', async () => {
    expect(await minifyChunk('/* only a comment */', output('iife'))).toBe('/* only a comment */')
  })

  it('returns the source map when the output asks for one', async () => {
    expect(await minifyChunk('var a = 1', output('iife', true))).toEqual({ code: 'var a=1;', map: expect.stringContaining('"mappings"') })
  })

  it('returns the source map for a hidden source map', async () => {
    expect(await minifyChunk('var a = 1', output('iife', 'hidden'))).toEqual({
      code: 'var a=1;',
      map: expect.stringContaining('"mappings"'),
    })
  })

  it('rejects a chunk terser cannot parse', async () => {
    await expect(minifyChunk('var = ;', output('iife'))).rejects.toThrow()
  })
})

describe('createMinifyPlugin', () => {
  it('minifies each chunk in its renderChunk hook', async () => {
    const renderChunk = createMinifyPlugin().renderChunk as (
      code: string,
      chunk: RenderedChunk,
      options: NormalizedOutputOptions
    ) => Promise<string>
    expect(await renderChunk(TOP_LEVEL, {} as RenderedChunk, output('cjs'))).toBe('console.log(42);')
  })
})
