import type { NormalizedOutputOptions, Plugin, SourceMapInput } from 'rollup'
import type { MinifyOptions } from 'terser'
import { minify } from 'terser'

/**
 * A minified chunk with the source map terser produced for it.
 */
interface MinifiedChunk {
  /** The minified code. */
  code: string
  /** The source map of the minification, as terser serialised it. */
  map: SourceMapInput
}

/**
 * Minifies one rendered chunk with terser, on the calling thread.
 *
 * The terser options are the ones `@rollup/plugin-terser` 1.0.0 derives from the output
 * options when it is given none of its own, so the minified bytes are the same as that
 * plugin's: a source map when the output asks for one, `module` for an ES output and
 * `toplevel` for a CommonJS one.
 *
 * @param code - The rendered chunk.
 * @param outputOptions - The output options of the chunk being written.
 * @returns The minified code, with its source map when the output asks for one.
 *
 * @example Minifying a CommonJS chunk, whose top-level names terser may then drop
 * ```typescript
 * await minifyChunk('var answer = 42\nconsole.log(answer)', { format: 'cjs', sourcemap: false } as NormalizedOutputOptions)
 * // => 'console.log(42);'
 * ```
 */
export const minifyChunk = async (code: string, outputOptions: NormalizedOutputOptions): Promise<string | MinifiedChunk> => {
  const sourceMap = outputOptions.sourcemap === true || typeof outputOptions.sourcemap === 'string'
  const options: MinifyOptions = { sourceMap }
  if (outputOptions.format === 'es') options.module = true
  if (outputOptions.format === 'cjs') options.toplevel = true
  const result = await minify(code, options)
  // why: `||`, not `??`, as the terser plugin writes it: a chunk that minifies to nothing is kept as rendered
  const minified = result.code || code
  if (sourceMap) return { code: minified, map: result.map as SourceMapInput }
  return minified
}

/**
 * Creates an output plugin that minifies every chunk with terser on the thread that runs
 * rollup.
 *
 * `@rollup/plugin-terser` minifies on a pool of worker threads started on its own file and
 * stops them without waiting. Once that plugin is bundled into the rollup worker, its file is
 * the whole worker bundle, so each thread loads rollup and its native module before it can
 * return, and a thread ended unwaited with a native module loaded can crash the process on
 * Windows. A minified output is a single iife or umd chunk, and the builder already runs one
 * worker process per output, so minifying in place costs no parallelism.
 *
 * @returns A rollup plugin to list in an output's `plugins`.
 *
 * @example Writing a minified twin of an IIFE bundle
 * ```typescript
 * await bundle.write({ file: 'dist/index.iife.min.js', format: 'iife', name: 'MyLib', plugins: [createMinifyPlugin()] })
 * ```
 */
export const createMinifyPlugin = (): Plugin => ({
  name: 'minify',
  renderChunk: (code, _chunk, outputOptions) => minifyChunk(code, outputOptions),
})
