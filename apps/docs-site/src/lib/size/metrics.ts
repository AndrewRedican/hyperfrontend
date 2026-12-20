import type { LoadedSizes, SizeFile } from './report'

/**
 * The two families of figures a report holds, each read three ways.
 *
 * A published figure is a file as the tarball holds it: raw, gzip, brotli. A
 * bundled figure is code after rollup and terser: minified, then the same two
 * compressions of it. One control picks the compression for both, and the two
 * families are never added together.
 */

/** How a figure is compressed: not at all, gzip at level 9, or brotli at quality 11. */
export type Compression = 'none' | 'gzip' | 'brotli'

/** Every compression, in the order a figure's three sizes hold them. */
export const COMPRESSIONS: readonly Compression[] = ['none', 'gzip', 'brotli']

/** One thing's three figures, in the order of {@link COMPRESSIONS}. */
export type Sizes = readonly [number, number, number]

/** What each compression of a bundled figure is called. */
export const BUNDLED_LABELS: Readonly<Record<Compression, string>> = { none: 'min', gzip: 'min + gzip', brotli: 'min + brotli' }

/** What each compression of a published figure is called. */
export const PUBLISHED_LABELS: Readonly<Record<Compression, string>> = { none: 'raw', gzip: 'gzip', brotli: 'brotli' }

/** What the control that picks a compression calls each. */
export const COMPRESSION_LABELS: Readonly<Record<Compression, string>> = { none: 'None', gzip: 'Gzip', brotli: 'Brotli' }

/**
 * The figure of one compression.
 *
 * @param sizes - A thing's three figures
 * @param compression - Which to read
 * @returns The figure, in bytes
 */
export function sizeOf(sizes: Sizes, compression: Compression): number {
  return sizes[COMPRESSIONS.indexOf(compression)] as number
}

/**
 * The three figures of bundled code.
 *
 * @param loaded - Minified, and minified compressed
 * @returns The figures, in the order of {@link COMPRESSIONS}
 */
export function bundledSizes(loaded: LoadedSizes): Sizes {
  return [loaded.min, loaded.minGzip, loaded.minBrotli]
}

/**
 * The three figures of a file as the tarball holds it. An executable has no compressed figure and keeps its raw size in all three.
 *
 * @param file - A file of a report
 * @returns The figures, in the order of {@link COMPRESSIONS}
 */
export function publishedSizes(file: Pick<SizeFile, 'raw' | 'gzip' | 'brotli'>): Sizes {
  return [file.raw, file.gzip ?? file.raw, file.brotli ?? file.raw]
}

/**
 * The sum of several things' figures, compression by compression.
 *
 * @param list - Each thing's three figures
 * @returns The three sums
 */
export function sumSizes(list: readonly Sizes[]): Sizes {
  const sum = (index: 0 | 1 | 2): number => list.reduce((total, sizes) => total + sizes[index], 0)
  return [sum(0), sum(1), sum(2)]
}

/**
 * Reads a compression from a text a link carries.
 *
 * @param value - The text, or null
 * @returns The compression it names, or none
 */
export function readCompression(value: string | null): Compression {
  return COMPRESSIONS.find((compression) => compression === value) ?? 'none'
}
