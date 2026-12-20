import type { SizeReport } from '@hyperfrontend/badges/size-report'
import { createHash } from 'node:crypto'
import { ANALYSER_FORMAT } from '@hyperfrontend/badges/size-report'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** What a spec changes about a report. */
export interface ReportOptions {
  /** The package; nexus when omitted. */
  readonly name?: string
  /** The version; 1.0.0 when omitted. */
  readonly version?: string
  /** The analyser's format; the current one when omitted. */
  readonly format?: number
  /** The tarball's integrity; that of {@link tarballIntegrity} with seed 1 when omitted. */
  readonly integrity?: string
  /** The headline in bytes; 52418 when omitted. */
  readonly bytes?: number
  /** The headline's smallest other entry in bytes; none when omitted. */
  readonly smallest?: number
}

/**
 * The integrity of a tarball made of one seed, in npm's form.
 *
 * @param seed - Any number, a stand-in for a tarball's bytes.
 * @returns `sha512-` and the base64 of the SHA-512 of the seed's text.
 *
 * @example
 * ```typescript
 * tarballIntegrity(1) !== tarballIntegrity(2) // => true
 * ```
 */
export function tarballIntegrity(seed: number): string {
  return `sha512-${createHash('sha512').update(`${seed}`).digest('base64')}`
}

/**
 * A size report that holds: one ESM entry and its manifest, of the package and version given.
 *
 * @param options - See {@link ReportOptions}.
 * @returns The report's JSON text, as the pipeline uploads it.
 *
 * @example
 * ```typescript
 * const body = reportText({ version: '3.0.6' })
 * ```
 */
export function reportText(options: ReportOptions = {}): string {
  const report: SizeReport = {
    schema: 1,
    subject: {
      name: options.name ?? '@hyperfrontend/nexus',
      version: options.version ?? '1.0.0',
      integrity: options.integrity ?? tarballIntegrity(1),
      packed: 216683,
      unpacked: 971080,
      files: 2,
    },
    measuredWith: {
      format: options.format ?? ANALYSER_FORMAT,
      rollup: '4.64.10',
      terser: '5.51.4',
      node: 'v24.18.0',
      gzipLevel: 9,
      brotliQuality: 11,
    },
    headline: {
      kind: 'min',
      entry: '.',
      bytes: options.bytes ?? 52418,
      smallest: options.smallest === undefined ? null : { entry: './common', bytes: options.smallest },
    },
    files: [
      {
        path: 'index.mjs',
        role: 'own',
        owner: null,
        format: 'esm',
        minified: false,
        sha256: 'c'.repeat(64),
        raw: 215110,
        gzip: 50000,
        brotli: 45000,
        loaded: { min: 52418, minGzip: 15483, minBrotli: 13864 },
      },
      {
        path: 'package.json',
        role: 'manifest',
        owner: null,
        format: null,
        minified: false,
        sha256: 'd'.repeat(64),
        raw: 500,
        gzip: 300,
        brotli: 250,
        loaded: null,
      },
    ],
    entries: [
      {
        subpath: '.',
        conditions: { import: './index.mjs' },
        bundle: { min: 52418, minGzip: 15483, minBrotli: 13864, files: ['index.mjs'], rendered: [118204], external: ['node:crypto'] },
        exports: [
          {
            name: 'run',
            min: 50882,
            minGzip: 15051,
            minBrotli: 13500,
            files: ['index.mjs'],
            rendered: [114730],
            external: ['node:crypto'],
          },
        ],
      },
    ],
    unfollowed: 0,
  }
  return stringify(report)
}
