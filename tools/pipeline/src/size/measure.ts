/**
 * The six quantities of a size report: a file's shipped sizes (raw, gzip 9, brotli 11) and the
 * loaded sizes of code (terser's bytes, and those compressed the same two ways).
 *
 * @module size/measure
 */

import type { MinifyOptions } from 'terser'
import type { FileFormat, Loaded, Shipped } from '@hyperfrontend/badges/size-report'
import { promisify } from 'node:util'
import { brotliCompress, brotliCompressSync, constants, gzip, gzipSync } from 'node:zlib'
import { minify } from 'terser'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'

// note: the compression every figure is measured at: gzip at level 9 and brotli at quality 11
const GZIP_LEVEL = 9
const BROTLI_QUALITY = 11

// note: the two compressions, run on the thread pool
const gzipAsync = promisify(gzip)
const brotliAsync = promisify(brotliCompress)

/**
 * Measures a file as the tarball holds it: raw, gzip at level 9 and brotli at quality 11, compressed on the thread pool so the files of a
 * package are measured on several cores at once. A binary file is not compressed.
 *
 * @param bytes - The file's bytes as the tarball holds them.
 * @param binary - Whether the file is an executable.
 * @returns Its shipped sizes.
 *
 * @example An executable keeps its raw size alone
 * ```typescript
 * await shippedSizes(Buffer.from('\x7fELF'), true) // => { raw: 4, gzip: null, brotli: null }
 * ```
 */
export async function shippedSizes(bytes: Buffer, binary: boolean): Promise<Shipped> {
  if (binary) return { raw: bytes.length, gzip: null, brotli: null }
  const [gzipped, brotlied] = await promiseAll([
    gzipAsync(bytes, { level: GZIP_LEVEL }),
    brotliAsync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } }),
  ])
  return { raw: bytes.length, gzip: gzipped.length, brotli: brotlied.length }
}

/**
 * Measures loaded code already minified: its bytes, and those bytes compressed with gzip at level 9 and brotli at quality 11.
 *
 * @param minified - The minified code.
 * @returns Its loaded sizes.
 *
 * @example Code already minified
 * ```typescript
 * loadedOf(Buffer.from('export const a=1;')).min // => 17
 * ```
 */
export function loadedOf(minified: Buffer): Loaded {
  return {
    min: minified.length,
    minGzip: gzipSync(minified, { level: GZIP_LEVEL }).length,
    minBrotli: brotliCompressSync(minified, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY } }).length,
  }
}

/**
 * The options terser runs with, as the builder's `terser()` sets them for a format: its defaults, with `module` for ESM and `toplevel` for
 * CommonJS.
 *
 * @param format - The code's module format.
 * @returns The options terser is given.
 *
 * @example ESM is minified as a module
 * ```typescript
 * terserOptions('esm') // => { module: true }
 * ```
 */
export function terserOptions(format: FileFormat): MinifyOptions {
  if (format === 'esm') return { module: true }
  return format === 'cjs' ? { toplevel: true } : {}
}

/**
 * Minifies code with terser as the builder does for its format.
 *
 * @param code - The text terser reads.
 * @param format - Its module format.
 * @returns The minified bytes.
 * @throws {Error} Where terser cannot read the code.
 *
 * @example A module minified
 * ```typescript
 * (await minified('export const answer = 40 + 2\n', 'esm')).toString() // => 'export const answer=42;'
 * ```
 */
export async function minified(code: string, format: FileFormat): Promise<Buffer> {
  // why: terser rejects code it cannot read, and writes code whenever no option asks it not to
  return Buffer.from((await minify(code, terserOptions(format))).code as string)
}

/**
 * The loaded sizes of one file minified alone; a `.min.js` file is not minified again, so its own bytes are its minified ones.
 *
 * @param bytes - The file's bytes as the tarball holds them.
 * @param format - Its module format.
 * @param alreadyMinified - Whether its name ends `.min.js`.
 * @returns Its loaded sizes.
 *
 * @example A shipped minified bundle measured as it is
 * ```typescript
 * declare const bundle: Buffer
 *
 * await loadedFile(bundle, 'iife', true) // => loadedOf(bundle)
 * ```
 */
export async function loadedFile(bytes: Buffer, format: FileFormat, alreadyMinified: boolean): Promise<Loaded> {
  return loadedOf(alreadyMinified ? bytes : await minified(bytes.toString('utf8'), format))
}
