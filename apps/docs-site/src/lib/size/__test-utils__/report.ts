import type { SizeFile, SizeReportView } from '../report'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/**
 * A file as a report holds one. Code is ESM unless said otherwise, compresses to a half and a quarter, and minifies to a tenth, which compresses the same way in whole bytes.
 *
 * @param path - Its path in the tarball
 * @param role - Its role
 * @param raw - Its bytes
 * @param more - Members that differ from what the role gives
 * @returns The entry of a report's `files` for it
 */
export function file(path: string, role: string, raw: number, more: Partial<SizeFile> = {}): SizeFile {
  const code = ['own', 'shared', 'workspace', 'npm'].includes(role)
  return {
    path,
    role,
    owner: null,
    format: code ? 'esm' : null,
    minified: false,
    raw,
    gzip: raw / 2,
    brotli: raw / 4,
    loaded: code ? { min: raw / 10, minGzip: raw / 20, minBrotli: floor(raw / 40) } : null,
    ...more,
  }
}

/** The files the service entry point's bundle keeps. */
const SERVICE_FILES = [
  '_dependencies/@hyperfrontend/server/store/index.mjs',
  '_dependencies/rollup/index.mjs',
  '_shared/memo/index.mjs',
  'service/index.mjs',
]

/**
 * A report of format 2: a package of two entry points that hold code, one that holds declarations alone and one with no `import`
 * condition, which vendors one workspace package and one npm package and ships a browser bundle both plain and minified.
 */
export const REPORT: SizeReportView = {
  name: '@hyperfrontend/forge',
  version: '0.7.0',
  packed: 1000,
  unpacked: 6840,
  fileCount: 13,
  format: 2,
  toolchain: { rollup: '4.64.10', terser: '5.51.4', node: 'v24.24.0' },
  headline: { kind: 'min', bytes: 300, smallest: 100 },
  files: [
    file('index.mjs', 'own', 1000),
    file('index.cjs', 'own', 1200, { format: 'cjs' }),
    file('service/index.mjs', 'own', 2000),
    file('_shared/memo/index.mjs', 'shared', 500),
    file('_dependencies/@hyperfrontend/server/store/index.mjs', 'workspace', 800, { owner: '@hyperfrontend/server' }),
    file('_dependencies/rollup/index.mjs', 'npm', 400, { owner: 'rollup' }),
    file('_dependencies/@hyperfrontend/server/index.d.ts', 'types', 60),
    file('index.d.ts', 'types', 40),
    file('bundle/index.iife.js', 'own', 300, { format: 'iife' }),
    file('bundle/index.iife.min.js', 'own', 120, { format: 'iife', minified: true }),
    file('README.md', 'docs', 100),
    file('bin/tool', 'binary', 300, { gzip: null, brotli: null }),
    file('package.json', 'manifest', 20),
  ],
  entries: [
    { subpath: './package.json', conditions: [['default', './package.json']], bundle: null, exports: null },
    {
      subpath: '.',
      conditions: [
        ['import', './index.mjs'],
        ['require', './index.cjs'],
        ['types', './index.d.ts'],
      ],
      bundle: { min: 100, minGzip: 50, minBrotli: 25, files: ['_shared/memo/index.mjs', 'index.mjs'], rendered: [100, 300], external: [] },
      exports: [
        { name: 'absent', min: 20, minGzip: 10, minBrotli: 5, files: ['_shared/memo/index.mjs'], rendered: [100], external: [] },
        { name: 'forge', min: 80, minGzip: 40, minBrotli: 20, files: ['index.mjs'], rendered: [300], external: [] },
      ],
    },
    {
      subpath: './service',
      conditions: [['import', './service/index.mjs']],
      bundle: { min: 300, minGzip: 150, minBrotli: 75, files: SERVICE_FILES, rendered: [300, 100, 100, 500], external: ['node:fs'] },
      exports: [
        { name: 'define', min: 30, minGzip: 15, minBrotli: 8, files: ['service/index.mjs'], rendered: [50], external: [] },
        { name: 'restore', min: 60, minGzip: 30, minBrotli: 15, files: ['service/index.mjs'], rendered: [90], external: [] },
        {
          name: 'runForge',
          min: 300,
          minGzip: 150,
          minBrotli: 75,
          files: SERVICE_FILES,
          rendered: [300, 100, 100, 500],
          external: ['node:fs'],
        },
        { name: 'settings', min: 30, minGzip: 15, minBrotli: 8, files: ['service/index.mjs'], rendered: [50], external: [] },
      ],
    },
    {
      subpath: './types',
      conditions: [['import', './types.mjs']],
      bundle: { min: 0, minGzip: 0, minBrotli: 0, files: [], rendered: null, external: [] },
      exports: [],
    },
  ],
}
