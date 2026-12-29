import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { parseInt } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { releaseManifestDigest, serializeReleaseManifest } from '@hyperfrontend/server/manifest'
import { gzipOf, npmFile, tarOf } from '../../src/upload/__test-utils__/tar-writer'

/** A demo's shell, as the `pack-shells` target gathered it. */
export interface DemoShell {
  /** The host's name for it: `demo-<x>-shell`. */
  readonly name: string
  /** Its package. */
  readonly package: string
  /** Its version. */
  readonly version: string
  /** The tarball's bytes. */
  readonly bytes: Buffer
  /** The SHA-256 of its `hf-release.json`, read with Node's own gunzip and a plain walk of the tar's headers. */
  readonly release: string
  /** Every regular file of the tarball by its path below `package/`, the manifest among them. */
  readonly files: ReadonlyMap<string, Buffer>
}

// note: A shell's tarball, named as `hf build` names it.
const SHELL = /^hyperfrontend-(demo-[a-z0-9-]+-shell)-([0-9]+\.[0-9]+\.[0-9]+)\.tgz$/

/**
 * Reads the regular files of a tar: each header's name and size, its body after it, up to the first zero block. Enough for the ustar `npm
 * pack` writes of short paths, which is what a packed shell holds.
 *
 * @param tar - The uncompressed tar.
 * @returns The files by their whole path.
 */
function untar(tar: Buffer): Map<string, Buffer> {
  const files = createMap<string, Buffer>()
  let at = 0
  while (at + 512 <= tar.length && tar[at] !== 0) {
    const name = tar
      .subarray(at, at + 100)
      .toString('utf8')
      .split('\0')[0] as string
    const size = parseInt(
      tar
        .subarray(at + 124, at + 136)
        .toString('ascii')
        .trim(),
      8
    )
    files.set(name, tar.subarray(at + 512, at + 512 + size))
    at += 512 + ceil(size / 512) * 512
  }
  return files
}

/**
 * Reads the demo shells the `pack-shells` target gathered, which the suite's task runs first.
 *
 * @param directory - The directory the target gathers them in.
 * @returns Each shell, in the order of its file name.
 * @throws {Error} When the directory holds no shell, which is the target not having run.
 */
export function demoShells(directory: string): DemoShell[] {
  const shells = (existsSync(directory) ? readdirSync(directory) : []).sort().flatMap((file) => {
    const match = SHELL.exec(file)
    if (match === null) {
      return []
    }
    const [, name = '', version = ''] = match
    const bytes = readFileSync(join(directory, file))
    const packed = untar(gunzipSync(bytes))
    const files = createMap([...packed].map(([path, body]) => [path.slice('package/'.length), body] as const))
    const release = createHash('sha256')
      .update(files.get('hf-release.json') ?? '')
      .digest('hex')
    return [{ name, package: `@hyperfrontend/${name}`, version, bytes, release, files }]
  })
  if (shells.length === 0) {
    throw createError(
      `no packed shell in ${directory}: run-many -t e2e -p service-artifact-host packs the demos first, which a run of the suite's task alone does not`
    )
  }
  return shells
}

/** A shell the suite packed itself. */
export interface PackedShell {
  /** The tarball. */
  readonly bytes: Buffer
  /** The SHA-256 of its manifest. */
  readonly release: string
}

/**
 * Packs files as `npm pack` writes a shell, listed in a canonical manifest written for them.
 *
 * @param pkg - The package the manifest names.
 * @param version - The version both the manifest and `package.json` already carry.
 * @param files - The files but the manifest, by path.
 * @returns The tarball and the SHA-256 of its manifest.
 */
export function packShell(pkg: string, version: string, files: ReadonlyMap<string, Buffer>): PackedShell {
  const paths = [...files.keys()].filter((path) => path !== 'hf-release.json').sort()
  const manifest = serializeReleaseManifest({
    schema: 1,
    name: pkg,
    version,
    files: paths.map((path) => {
      const body = files.get(path) as Buffer
      return { path, size: body.length, sha256: createHash('sha256').update(body).digest('hex') }
    }),
  })
  const ordered = ['package.json', ...paths.filter((path) => path !== 'package.json')]
  const tar = tarOf([
    ...ordered.map((path) => npmFile(`package/${path}`, files.get(path) as Buffer)),
    npmFile('package/hf-release.json', manifest),
  ])
  return { bytes: Buffer.from(gzipOf(tar)), release: releaseManifestDigest(manifest) }
}
