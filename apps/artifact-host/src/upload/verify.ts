import type { ReleaseManifest } from '@hyperfrontend/server/manifest'
import type { TarFile } from './tar'
import { createHash } from 'node:crypto'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createTextDecoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { checkReleaseManifest, releaseManifestDigest, serializeReleaseManifest } from '@hyperfrontend/server/manifest'
import { versionProblem } from '../wire/names'
import { inflateOne } from './gzip'
import { MANIFEST_PATH, collidingPath, pathProblem } from './paths'
import { readTar } from './tar'

/** One file a verified release lists: its path, size and SHA-256 as listed, and its bytes as received. */
export interface ListedFile {
  /** The path the manifest lists. */
  readonly path: string
  /** Its length in bytes. */
  readonly size: number
  /** Its SHA-256, in lower-case hexadecimal. */
  readonly sha256: string
  /** Its bytes, a view of the decompressed tar. */
  readonly bytes: Uint8Array
}

/** An upload that passed every check: the release's digest, its manifest and the files it lists. */
export interface VerifiedUpload {
  /** The SHA-256 of the manifest's bytes, computed by the host. */
  readonly release: string
  /** `hf-release.json` as received. */
  readonly manifest: Uint8Array
  /** The listed files, in the manifest's order; the manifest is not among them. */
  readonly files: readonly ListedFile[]
}

/** An upload the host refuses, with the code and the part of the request a client acts on. */
export interface UploadRefusal {
  /** 413 for an upload that decompresses past the bound, 422 for anything else. */
  readonly status: 413 | 422
  /** What is wrong. */
  readonly code: string
  /** The part of the request at fault, never a value from it. */
  readonly member: string | null
}

/** What the path of the publish says the upload must be: the name's `package` and the version. */
export interface Expected {
  /** The manifest's `name` must equal it. */
  readonly package: string
  /** The manifest's `version` must equal it. */
  readonly version: string
}

/** The most bytes `hf-release.json` and `package.json` may weigh: 1 MiB each. */
export const MAX_DOCUMENT_BYTES = 1048576

/** The most files a manifest may list. */
export const MAX_LISTED_FILES = 1000

/** A JSON document of the upload, read. */
interface ReadDocument {
  /** Its text. */
  readonly text: string
  /** Its value. */
  readonly value: unknown
}

/** The manifest of the upload, read and checked. */
interface ReadManifest {
  /** Its value. */
  readonly manifest: ReleaseManifest
  /** Its bytes as received. */
  readonly bytes: Uint8Array
}

// note: The members of `package.json` through which an install from the tarball would run or fetch something.
const INSTALL_EFFECTS = [
  'scripts',
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
  'bundleDependencies',
  'bundledDependencies',
  'gypfile',
]

const STRICT = createTextDecoder('utf-8', { fatal: true, ignoreBOM: true })

/**
 * Builds a refusal.
 *
 * @param code - What is wrong.
 * @param member - The part of the request at fault.
 * @param status - 422 unless the decompressed size is at fault.
 * @returns The refusal.
 */
function refused(code: string, member: string | null, status: 413 | 422 = 422): UploadRefusal {
  return { status, code, member }
}

/**
 * Reads a small JSON document of the upload: strict UTF-8, then JSON.
 *
 * @param bytes - The document's bytes, at most {@link MAX_DOCUMENT_BYTES}.
 * @returns The value, or `undefined` for bytes over the bound, not UTF-8 or not JSON.
 */
function readJson(bytes: Uint8Array): ReadDocument | undefined {
  if (bytes.length > MAX_DOCUMENT_BYTES) {
    return undefined
  }
  try {
    const text = STRICT.decode(bytes)
    return { text, value: parse(text) as unknown }
  } catch {
    return undefined
  }
}

/**
 * Reads the manifest of the upload and holds it to the format: present, within its bound, strict UTF-8, JSON, sound and canonical.
 *
 * @param files - The tar's regular files by path.
 * @returns The manifest and its bytes, or the refusal.
 */
function readManifest(files: ReadonlyMap<string, TarFile>): ReadManifest | UploadRefusal {
  const file = files.get(MANIFEST_PATH)
  if (file === undefined) {
    return refused('manifest-missing', MANIFEST_PATH)
  }
  const read = readJson(file.bytes)
  if (read === undefined) {
    return refused('manifest-invalid', MANIFEST_PATH)
  }
  const [issue] = checkReleaseManifest(read.value)
  if (issue !== undefined) {
    return refused('manifest-invalid', issue.path === '' ? MANIFEST_PATH : issue.path)
  }
  const manifest = read.value as ReleaseManifest
  return serializeReleaseManifest(manifest) === read.text ? { manifest, bytes: file.bytes } : refused('manifest-invalid', MANIFEST_PATH)
}

/**
 * Holds the manifest's name and version to what the publish's path expects, and its version to the host's rule.
 *
 * @param manifest - The sound manifest.
 * @param expected - The name's package and the path's version.
 * @returns The refusal, or null.
 */
function identityRefusal(manifest: ReleaseManifest, expected: Expected): UploadRefusal | null {
  if (manifest.name !== expected.package) {
    return refused('manifest-name', 'name')
  }
  if (manifest.version !== expected.version) {
    return refused('manifest-version', 'version')
  }
  const problem = versionProblem(manifest.version)
  return problem === null ? null : refused(problem, 'version')
}

/**
 * Holds the listed files to the host's rules and to the tar: at most 1,000, every path servable and portable, none colliding, and the
 * tar's regular files exactly the listed ones and the manifest, each of its listed size and SHA-256.
 *
 * @param manifest - The sound manifest.
 * @param files - The tar's regular files by path.
 * @returns The listed files with their bytes, or the refusal.
 */
function listedFiles(manifest: ReleaseManifest, files: ReadonlyMap<string, TarFile>): readonly ListedFile[] | UploadRefusal {
  const listed = manifest.files
  if (listed.length > MAX_LISTED_FILES) {
    return refused('too-many-files', 'files')
  }
  for (const [index, file] of listed.entries()) {
    const problem = pathProblem(file.path)
    if (problem !== null) {
      return refused(problem, `files[${index}].path`)
    }
  }
  const colliding = collidingPath(listed.map((file) => file.path))
  if (colliding !== null) {
    return refused('path-collision', `files[${colliding}].path`)
  }
  if (files.size !== listed.length + 1) {
    return listed.every((file) => files.has(file.path)) ? refused('file-unlisted', 'tarball') : missing(listed, files)
  }
  const found: ListedFile[] = []
  for (const [index, file] of listed.entries()) {
    const bytes = files.get(file.path)?.bytes
    if (bytes === undefined) {
      return refused('file-missing', `files[${index}].path`)
    }
    if (bytes.length !== file.size) {
      return refused('file-size', `files[${index}].size`)
    }
    if (createHash('sha256').update(bytes).digest('hex') !== file.sha256) {
      return refused('file-digest', `files[${index}].sha256`)
    }
    found.push({ path: file.path, size: file.size, sha256: file.sha256, bytes })
  }
  return found
}

/**
 * Names the first listed file the tar does not hold.
 *
 * @param listed - The listed files.
 * @param files - The tar's regular files by path.
 * @returns The refusal `file-missing`.
 */
function missing(listed: ReleaseManifest['files'], files: ReadonlyMap<string, TarFile>): UploadRefusal {
  return refused('file-missing', `files[${listed.findIndex((file) => !files.has(file.path))}].path`)
}

/**
 * Holds `package.json` to what npm installs and runs: listed, a JSON object under the manifest's name and version, with nothing that would
 * run or fetch on install, and no `binding.gyp` at the release's root.
 *
 * @param manifest - The sound manifest.
 * @param files - The listed files with their bytes.
 * @returns The refusal, or null.
 */
function packageRefusal(manifest: ReleaseManifest, files: readonly ListedFile[]): UploadRefusal | null {
  const file = files.find((listed) => listed.path === 'package.json')
  const read = file === undefined ? undefined : readJson(file.bytes)
  const value = read?.value
  const record = typeof value === 'object' && value !== null && !isArray(value) ? (value as Readonly<Record<string, unknown>>) : null
  if (record === null || record['name'] !== manifest.name || record['version'] !== manifest.version) {
    return refused('package-json', 'package.json')
  }
  const effect = INSTALL_EFFECTS.some((member) => member in record) || files.some((listed) => listed.path === 'binding.gyp')
  return effect ? refused('install-effect', 'package.json') : null
}

/**
 * Tells whether the outcome of a verification is a refusal.
 *
 * @param value - What {@link verifyUpload} resolved with.
 * @returns `true` for a refusal.
 *
 * @example Branching on the outcome
 * ```typescript
 * const outcome = await verifyUpload(body, { package: '@hyperfrontend/demo-clock-shell', version: '0.3.0' })
 * if (isUploadRefusal(outcome)) return jsonResponse(outcome.status, { schema: 1, code: outcome.code, member: outcome.member })
 * ```
 */
export function isUploadRefusal(value: VerifiedUpload | UploadRefusal): value is UploadRefusal {
  return 'code' in value
}

/**
 * Verifies an upload in memory before anything is stored: one gzip member, a tar of the subset `npm pack` writes read as npm reads it, a
 * canonical `hf-release.json` naming the expected package and version, every listed path servable, portable and free of collisions, the tar's
 * files exactly the listed ones with their listed sizes and digests, and a `package.json` that installs nothing more than its files. The
 * release's digest is computed here from the manifest's bytes.
 *
 * @param body - The upload, as read whole.
 * @param expected - The name's package and the path's version.
 * @returns The verified release, or the first refusal: 413 `unpacked-too-large`, else 422 with its code.
 *
 * @example Verifying the clock shell's tarball
 * ```typescript
 * const outcome = await verifyUpload(tarball, { package: '@hyperfrontend/demo-clock-shell', version: '0.3.0' })
 * // => { release: '74aa9ac9...', manifest: <bytes>, files: [7 files] }
 * ```
 */
export async function verifyUpload(body: Uint8Array, expected: Expected): Promise<VerifiedUpload | UploadRefusal> {
  const inflated = await inflateOne(body)
  if ('reason' in inflated) {
    return inflated.reason === 'too-large' ? refused('unpacked-too-large', 'tarball', 413) : refused('tarball-invalid', 'tarball')
  }
  const reading = readTar(inflated.bytes)
  if ('rule' in reading) {
    return refused('tarball-invalid', 'tarball')
  }
  const files = createMap(reading.files.map((file) => [file.path, file] as const))
  const read = readManifest(files)
  if ('code' in read) {
    return read
  }
  const listed = identityRefusal(read.manifest, expected) ?? listedFiles(read.manifest, files)
  if ('code' in listed) {
    return listed
  }
  return packageRefusal(read.manifest, listed) ?? { release: releaseManifestDigest(read.bytes), manifest: read.bytes, files: listed }
}
