import { createHash } from 'node:crypto'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { releaseManifestDigest, serializeReleaseManifest } from '@hyperfrontend/server/manifest'
import { gzipOf, npmFile, tarOf } from '../upload/__test-utils__/tar-writer'

/** A shell tarball a spec wrote, as `npm pack` writes one. */
export interface Shell {
  /** The tarball's bytes. */
  readonly bytes: Uint8Array
  /** The SHA-256 of its manifest's bytes. */
  readonly release: string
  /** Its manifest's text. */
  readonly manifest: string
  /** The SHA-256 of the tarball. */
  readonly tarball: string
  /** The files it lists, by path, `package.json` among them. */
  readonly files: Readonly<Record<string, string>>
}

/** What a shell is written from. */
export interface ShellOptions {
  /** The package its manifest and `package.json` name. */
  readonly package: string
  /** Its version. */
  readonly version: string
  /** Files laid over an `index.mjs` and a `README.md`, by path. */
  readonly files?: Readonly<Record<string, string>>
  /** Bytes appended to the tarball, after its gzip member. */
  readonly trailing?: Uint8Array
}

/**
 * Hashes bytes with SHA-256.
 *
 * @param bytes - The bytes, or a text in UTF-8.
 * @returns The digest in hexadecimal.
 */
export function sha256(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Writes a shell as features' build packs one: its files and `package.json`, listed in a canonical manifest, packed under `package/` and
 * compressed as one gzip member.
 *
 * @param options - The package, the version and the files.
 * @returns The tarball and what it holds.
 */
export function shellTarball(options: ShellOptions): Shell {
  const files: Record<string, string> = {
    'README.md': `# ${options.package}\n`,
    'index.mjs': 'export const tick = 1\n',
    'package.json': `${stringify({ name: options.package, version: options.version, exports: { '.': './index.mjs' } }, null, 2)}\n`,
    ...options.files,
  }
  const paths = keys(files).sort()
  const manifest = serializeReleaseManifest({
    schema: 1,
    name: options.package,
    version: options.version,
    files: paths.map((path) => ({ path, size: Buffer.byteLength(files[path] as string), sha256: sha256(files[path] as string) })),
  })
  const tar = tarOf([
    npmFile('package/package.json', files['package.json']),
    ...paths.filter((path) => path !== 'package.json').map((path) => npmFile(`package/${path}`, files[path])),
    npmFile('package/hf-release.json', manifest),
  ])
  const bytes = Buffer.concat([gzipOf(tar), options.trailing ?? Buffer.alloc(0)])
  return { bytes, release: releaseManifestDigest(manifest), manifest, tarball: sha256(bytes), files }
}
