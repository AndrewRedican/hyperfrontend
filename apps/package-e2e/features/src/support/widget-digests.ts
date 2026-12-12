import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { expect } from '@hyperfrontend/testing'

/** The sidecar of a built shell that stamps the features version which built it. */
const WIDGET_METADATA = 'metadata.json'

/**
 * The SHA-256 of every file the fixed widget's build lists but `metadata.json`, recorded on Linux from the case's own diagnostic.
 *
 * A change to what a shell bundles (the features SDK's runtime code, the builder, a bundled dependency) changes these, and such a change records
 * the new values from the printed diagnostic in the same commit; a features release by itself changes nothing.
 */
const E2E_WIDGET_FILE_DIGESTS: Readonly<Record<string, string>> = {
  'README.md': '7f0d8fb5e5f2862359b71af73cbe5bdddff83d3f3713fce019355612770e7773',
  'index.cjs': 'eb9339558e18512e06922143ce952c37e7244963fab1dbcb81d02c29c9326432',
  'index.d.ts': '31af11da564fca247716dc0887f1752b07cd4c608ebcb8c3cdb9dd076fbfb921',
  'index.d.ts.map': 'fdb6171252550cfdfe284d69e9f4f19e32bd1ef7674c0012f1fc818dafb68061',
  'index.mjs': '2e6294d4e8bffea919e30b3e08eaaf3ebe795da838425990d17b0ee79714fae0',
  'package.json': '6d75d88f9f2b0c9d8b43a838833053e5d2da80a14bdae3628b18a9c916205660',
}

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
  /** The digest of every listed file but `metadata.json`, by path. */
  readonly files: Readonly<Record<string, string>>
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
 * Writes what the fixed widget must build to: a manifest digest of its shape, the recorded file digests, the recorded `metadata.json` with its
 * `sdk` set to the installed features version, which a release bumps without a source change, and the digest of the sidecar's own bytes,
 * which the manifest must list.
 *
 * @param outDir - The directory the build wrote.
 * @returns The digests and the sidecar's value the build must match.
 */
export function recordedWidget(outDir: string): WidgetDigests<unknown> {
  const sdk = createRequire(import.meta.url)('@hyperfrontend/features/package.json').version as string
  return {
    digest: expect.stringMatching(/^[0-9a-f]{64}$/),
    files: E2E_WIDGET_FILE_DIGESTS,
    metadata: { ...E2E_WIDGET_METADATA, sdk },
    metadataDigest: createHash('sha256')
      .update(readFileSync(join(outDir, WIDGET_METADATA)))
      .digest('hex'),
  }
}
