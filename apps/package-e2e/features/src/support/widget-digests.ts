import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { expect } from '@hyperfrontend/testing'

/** The sidecar of a built shell that stamps the features version which built it. */
const WIDGET_METADATA = 'metadata.json'

/** The variable a pipeline leg names the directory under, where a task records the outputs that must be the same bytes on every platform. */
const PORTABLE_VARIABLE = 'HF_PIPELINE_PORTABLE'

/** Every file the fixed widget's build lists but `metadata.json`. */
const E2E_WIDGET_FILES: readonly string[] = ['README.md', 'index.cjs', 'index.d.ts', 'index.d.ts.map', 'index.mjs', 'package.json']

/** The fixed widget's `metadata.json` as recorded, with its `sdk` set at run time to the installed features version. */
const E2E_WIDGET_METADATA: Readonly<Record<string, unknown>> = {
  name: 'e2e-widget',
  version: '0.0.1',
  url: 'http://localhost:4300/',
  contract: {
    emitted: [
      {
        type: 'tick',
        description: 'Time snapshot the feature streams to its host.',
        schema: { type: 'object', properties: { epochMs: { type: 'number' } }, required: ['epochMs'] },
      },
    ],
    accepted: [{ type: 'ping', description: 'Liveness probe the host sends to the feature.' }],
  },
  modes: ['embedded', 'dialog'],
  protocol: 'v3',
  generatedBy: '@hyperfrontend/features',
}

/** One file a built manifest lists, as far as the case reads it. */
interface ListedFile {
  /** Its path below the package root. */
  readonly path: string
  /** The SHA-256 of its bytes. */
  readonly sha256: string
}

/** What the case compares: the manifest's digest, every listed file's digest but the sidecar's, the sidecar's value, and its listed digest. */
interface WidgetDigests<Digest> {
  /** The digest of the manifest's bytes, or a matcher of its shape. */
  readonly digest: Digest
  /** The digest of every listed file but `metadata.json`, by path, or a matcher of each. */
  readonly files: Readonly<Record<string, Digest>>
  /** The parsed `metadata.json`. */
  readonly metadata: unknown
  /** The digest of `metadata.json`, as the manifest lists it or as its bytes hash. */
  readonly metadataDigest: string | undefined
}

/**
 * Reads what a build of the fixed widget produced: its manifest's digest and file list and its `metadata.json`.
 *
 * @param files - The files the built manifest lists.
 * @param outDir - The directory the build wrote.
 * @returns The digests and the sidecar's value, as the case compares them.
 */
export function builtWidget(files: readonly ListedFile[], outDir: string): WidgetDigests<string> {
  return {
    digest: createHash('sha256')
      .update(readFileSync(join(outDir, 'hf-release.json')))
      .digest('hex'),
    files: Object.fromEntries(files.filter((file) => file.path !== WIDGET_METADATA).map((file) => [file.path, file.sha256])),
    metadata: JSON.parse(readFileSync(join(outDir, WIDGET_METADATA), 'utf8')) as unknown,
    metadataDigest: files.find((file) => file.path === WIDGET_METADATA)?.sha256,
  }
}

/**
 * Records the digests of a build of the fixed widget where a pipeline leg asks for them, so the legs' builds are compared with each other
 * once they have ended: a change to what a shell bundles passes, and a platform that builds other bytes fails the run. Off a leg nothing is
 * written.
 *
 * @param built - What the build produced
 */
export function recordWidget(built: WidgetDigests<string>): void {
  const directory = process.env[PORTABLE_VARIABLE]
  if (directory === undefined) return
  mkdirSync(directory, { recursive: true })
  writeFileSync(
    join(directory, 'e2e-widget.json'),
    `${JSON.stringify({ ...built.files, [WIDGET_METADATA]: built.metadataDigest }, null, 2)}\n`
  )
}

/**
 * Writes what the fixed widget must build to on any platform: a manifest digest of its shape, a digest for each file it must list, the
 * recorded `metadata.json` with its `sdk` set to the installed features version, which a release bumps without a source change, and the
 * digest of the sidecar's own bytes, which the manifest must list.
 *
 * @param outDir - The directory the build wrote.
 * @returns The shape the build must match.
 */
export function expectedWidget(outDir: string): WidgetDigests<unknown> {
  const sdk = createRequire(import.meta.url)('@hyperfrontend/features/package.json').version as string
  const digest = expect.stringMatching(/^[0-9a-f]{64}$/)
  return {
    digest,
    files: Object.fromEntries(E2E_WIDGET_FILES.map((file) => [file, digest])),
    metadata: { ...E2E_WIDGET_METADATA, sdk },
    metadataDigest: createHash('sha256')
      .update(readFileSync(join(outDir, WIDGET_METADATA)))
      .digest('hex'),
  }
}
