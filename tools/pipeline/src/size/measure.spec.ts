import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { describe, expect, it } from '@hyperfrontend/testing'
import { loadedFile, loadedOf, minified, shippedSizes, terserOptions } from './measure'

/** Some code, long enough that compression changes its size. */
const CODE = Array.from({ length: 40 }, (_, index) => `export const value${index} = 'the value numbered ${index}'`).join('\n')

describe('shippedSizes', () => {
  it('measures raw, gzip at level 9 and brotli at quality 11', async () => {
    const bytes = Buffer.from(CODE)
    expect(await shippedSizes(bytes, false)).toEqual({
      raw: bytes.length,
      gzip: gzipSync(bytes, { level: 9 }).length,
      brotli: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    })
  })

  it('compresses no executable', async () => {
    expect(await shippedSizes(Buffer.alloc(10), true)).toEqual({ raw: 10, gzip: null, brotli: null })
  })
})

describe('terserOptions', () => {
  it('minifies ESM as a module, CommonJS at its top level, and anything else with the defaults', () => {
    expect(['esm', 'cjs', 'iife', 'umd', 'script'].map((format) => terserOptions(format as 'esm'))).toEqual([
      { module: true },
      { toplevel: true },
      {},
      {},
      {},
    ])
  })
})

describe('minified', () => {
  it('minifies a module', async () => {
    expect((await minified('export const answer = 40 + 2\n', 'esm')).toString()).toBe('export const answer=42;')
  })

  it('throws on code terser cannot read', async () => {
    await expect(minified('const = ;', 'script')).rejects.toThrow()
  })
})

describe('loadedFile', () => {
  it('takes a .min.js file as already minified', async () => {
    const bytes = Buffer.from('var a=1;')
    expect(await loadedFile(bytes, 'iife', true)).toEqual(loadedOf(bytes))
  })

  it('minifies any other file alone', async () => {
    expect((await loadedFile(Buffer.from(CODE), 'esm', false)).min).toBeLessThan(CODE.length)
  })
})
