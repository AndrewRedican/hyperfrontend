import { createHash } from 'node:crypto'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { serializeReleaseManifest } from '@hyperfrontend/server/manifest'
import { describe, expect, it } from '@hyperfrontend/testing'
import { entry, gzipOf, npmFile, tarOf } from './__test-utils__/tar-writer'
import { MAX_UNPACKED_BYTES } from './gzip'
import { isUploadRefusal, verifyUpload } from './verify'

/** The manifest's value, before it is written. */
interface ManifestValue {
  /** Always 1. */
  readonly schema: 1
  /** The package. */
  readonly name: string
  /** The version. */
  readonly version: string
  /** The listed files. */
  readonly files: readonly { readonly path: string; readonly size: number; readonly sha256: string }[]
}

/** What a spec changes about the upload it builds. */
interface UploadOptions {
  /** Files listed and packed, besides `package.json`. */
  readonly files?: Readonly<Record<string, string | Uint8Array>>
  /** The text of `package.json`, or null for none. */
  readonly packageJson?: string | null
  /** The manifest's name; the expected package when omitted. */
  readonly name?: string
  /** The manifest's version; the expected version when omitted. */
  readonly version?: string
  /** Writes the manifest's file from its value; canonical when omitted. */
  readonly manifest?: (value: ManifestValue) => string | Uint8Array
  /** Files packed and not listed. */
  readonly unlisted?: Readonly<Record<string, string>>
  /** Listed paths left out of the tar. */
  readonly unpacked?: readonly string[]
  /** Leaves the manifest out of the tar. */
  readonly noManifest?: boolean
}

// note: The package and version every upload of this spec is expected to carry.
const EXPECTED = { package: '@acme/clock-shell', version: '1.4.0' }

/**
 * Writes `package.json` as a shell's.
 *
 * @param members - Members laid over the expected name and version.
 * @returns Its text.
 */
function packageJson(members: Readonly<Record<string, unknown>> = {}): string {
  return `${stringify({ name: EXPECTED.package, version: EXPECTED.version, exports: { '.': './index.mjs' }, ...members }, null, 2)}\n`
}

/**
 * Builds an upload: the files and `package.json`, listed in a manifest, packed as npm packs them, compressed as one member.
 *
 * @param options - What the spec changes.
 * @returns The upload's bytes.
 */
function upload(options: UploadOptions = {}): Uint8Array {
  const given = options.packageJson === undefined ? packageJson() : options.packageJson
  const files: Record<string, string | Uint8Array> = {
    'index.mjs': 'export const tick = 1\n',
    ...(given === null ? {} : { 'package.json': given }),
    ...options.files,
  }
  const listed = keys(files)
    .sort()
    .map((path) => {
      const bytes = Buffer.from(files[path] as string | Uint8Array)
      return { path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
    })
  const value: ManifestValue = {
    schema: 1,
    name: options.name ?? EXPECTED.package,
    version: options.version ?? EXPECTED.version,
    files: listed,
  }
  const manifest = options.manifest?.(value) ?? serializeReleaseManifest(value)
  const packed = keys(files)
    .filter((path) => !(options.unpacked ?? []).includes(path))
    .map((path) => npmFile(`package/${path}`, files[path]))
  const unlisted = entries(options.unlisted ?? {}).map(([path, text]) => npmFile(`package/${path}`, text))
  const manifestEntry = options.noManifest === true ? [] : [entry('package/hf-release.json', manifest)]
  return gzipOf(tarOf([...packed, ...unlisted, ...manifestEntry]))
}

/**
 * Verifies an upload against the expected package and version, and answers its refusal or the release's digest and paths.
 *
 * @param body - The upload.
 * @param expected - What the path expects; the spec's own when omitted.
 * @returns The refusal, or what was verified.
 */
async function outcome(body: Uint8Array, expected = EXPECTED): Promise<unknown> {
  const verified = await verifyUpload(body, expected)
  return isUploadRefusal(verified) ? verified : { release: verified.release, paths: verified.files.map((file) => file.path) }
}

describe('verifyUpload', () => {
  it('verifies a release and digests its manifest', async () => {
    const body = upload()
    const manifest = serializeReleaseManifest({
      schema: 1,
      name: EXPECTED.package,
      version: EXPECTED.version,
      files: [
        { path: 'index.mjs', size: 22, sha256: createHash('sha256').update('export const tick = 1\n').digest('hex') },
        { path: 'package.json', size: packageJson().length, sha256: createHash('sha256').update(packageJson()).digest('hex') },
      ],
    })
    expect(await outcome(body)).toEqual({
      release: createHash('sha256').update(manifest).digest('hex'),
      paths: ['index.mjs', 'package.json'],
    })
  })

  it('answers the listed files with their sizes, digests and bytes, and the manifest as received', async () => {
    const verified = await verifyUpload(upload(), EXPECTED)
    const shown = isUploadRefusal(verified)
      ? verified
      : {
          manifest: Buffer.from(verified.manifest).toString('utf8').startsWith('{\n  "schema": 1,'),
          files: verified.files.map((file) => [file.path, file.size, file.sha256.length, Buffer.from(file.bytes).toString('utf8').length]),
        }
    expect(shown).toEqual({
      manifest: true,
      files: [
        ['index.mjs', 22, 64, 22],
        ['package.json', packageJson().length, 64, packageJson().length],
      ],
    })
  })

  it.each([
    ['a body that is not gzip', Buffer.from('not a tarball'), 'tarball-invalid', 'tarball'],
    ['a tar that breaks a rule', gzipOf(tarOf([entry('package/a.js', 'A')], { end: 1 })), 'tarball-invalid', 'tarball'],
    ['no manifest', upload({ noManifest: true }), 'manifest-missing', 'hf-release.json'],
    ['a manifest over 1 MiB', upload({ manifest: () => ' '.repeat(1048577) }), 'manifest-invalid', 'hf-release.json'],
    [
      'a manifest that is not UTF-8',
      upload({ manifest: () => Buffer.from([0x7b, 0xc3, 0x28, 0x7d]) }),
      'manifest-invalid',
      'hf-release.json',
    ],
    ['a manifest that is not JSON', upload({ manifest: () => '{' }), 'manifest-invalid', 'hf-release.json'],
    [
      'a manifest behind a byte order mark',
      upload({ manifest: (value) => `\ufeff${serializeReleaseManifest(value)}` }),
      'manifest-invalid',
      'hf-release.json',
    ],
    ['a manifest that is no object', upload({ manifest: () => '[]\n' }), 'manifest-invalid', 'hf-release.json'],
    [
      'a manifest with a bad digest',
      upload({ manifest: (value) => `${stringify({ ...value, files: [{ ...value.files[0], sha256: 'x' }] }, null, 2)}\n` }),
      'manifest-invalid',
      'files[0].sha256',
    ],
    ['a manifest not in canonical form', upload({ manifest: (value) => stringify(value) }), 'manifest-invalid', 'hf-release.json'],
    ['another package', upload({ name: '@acme/other-shell' }), 'manifest-name', 'name'],
    ['another version', upload({ version: '1.4.1' }), 'manifest-version', 'version'],
  ])('refuses %s', async (_name, body, code, member) => {
    expect(await outcome(body)).toEqual({ status: 422, code, member })
  })

  it('refuses an upload that decompresses past 64 MiB with 413', async () => {
    expect(await outcome(gzipOf(createUint8Array(MAX_UNPACKED_BYTES + 512)))).toEqual({
      status: 413,
      code: 'unpacked-too-large',
      member: 'tarball',
    })
  })

  it.each([
    ['build metadata', '1.4.0+build', 'version-build'],
    ['more than 128 characters', `1.4.0-${'a'.repeat(123)}`, 'version-too-long'],
    ['a number of 16 digits', '9007199254740992.0.0', 'version-invalid'],
  ])('refuses a version with %s', async (_name, version, code) => {
    const expected = { package: EXPECTED.package, version }
    expect(await outcome(upload({ version, packageJson: packageJson({ version }) }), expected)).toEqual({
      status: 422,
      code,
      member: 'version',
    })
  })
})

describe('verifyUpload on the listed files', () => {
  it('refuses more than 1,000 listed files', async () => {
    const files = fromEntries(from({ length: 1000 }, (_unused, at) => [`f${at}.js`, '']))
    expect(await outcome(upload({ files, unpacked: keys(files) }))).toEqual({ status: 422, code: 'too-many-files', member: 'files' })
  })

  it.each([
    ['a path past 512 bytes', { [`${'a'.repeat(513)}`]: '' }, 'path-too-long', 'files[0].path'],
    ['a path the kernel never serves', { 'a\u202eb.js': '' }, 'path-unservable', 'files[0].path'],
    ['a path npm installs under another name', { 'a:b.js': '' }, 'path-unportable', 'files[0].path'],
    ['a .gitignore', { 'lib/.gitignore': '' }, 'path-unportable', 'files[1].path'],
    ['two paths one file system holds as one', { 'A.js': 'a', 'a.js': 'b' }, 'path-collision', 'files[1].path'],
  ])('refuses %s', async (_name, files, code, member) => {
    expect(await outcome(upload({ files }))).toEqual({ status: 422, code, member })
  })

  it.each([
    ['a file the manifest does not list', upload({ unlisted: { 'extra.js': 'X' } }), 'file-unlisted', 'tarball'],
    ['a listed file the tar does not hold', upload({ files: { 'b.js': 'B' }, unpacked: ['b.js'] }), 'file-missing', 'files[0].path'],
    [
      'a listed file in place of which the tar holds another',
      upload({ files: { 'b.js': 'B' }, unpacked: ['b.js'], unlisted: { 'c.js': 'C' } }),
      'file-missing',
      'files[0].path',
    ],
    [
      'a file of another size than listed',
      upload({
        files: { 'b.js': 'B' },
        manifest: (value) =>
          serializeReleaseManifest({
            ...value,
            files: value.files.map((file) => ({ ...file, size: file.path === 'b.js' ? 2 : file.size })),
          }),
      }),
      'file-size',
      'files[0].size',
    ],
    [
      'a file of another digest than listed',
      upload({
        files: { 'b.js': 'B' },
        manifest: (value) =>
          serializeReleaseManifest({
            ...value,
            files: value.files.map((file) => ({ ...file, sha256: file.path === 'b.js' ? '0'.repeat(64) : file.sha256 })),
          }),
      }),
      'file-digest',
      'files[0].sha256',
    ],
  ])('refuses %s', async (_name, body, code, member) => {
    expect(await outcome(body)).toEqual({ status: 422, code, member })
  })
})

describe('verifyUpload on package.json', () => {
  it.each([
    ['none', null],
    ['one over 1 MiB', `${packageJson().slice(0, -2)}${' '.repeat(1048576)}}\n`],
    ['one that is not JSON', '{'],
    ['an array', '[]\n'],
    ['null', 'null\n'],
    ['one of another name', packageJson({ name: '@acme/other' })],
    ['one of another version', packageJson({ version: '1.4.1' })],
  ])('refuses %s', async (_name, text) => {
    expect(await outcome(upload({ packageJson: text }))).toEqual({ status: 422, code: 'package-json', member: 'package.json' })
  })

  it.each(['scripts', 'dependencies', 'optionalDependencies', 'peerDependencies', 'bundleDependencies', 'bundledDependencies', 'gypfile'])(
    'refuses a package.json that holds %s',
    async (member) => {
      expect(await outcome(upload({ packageJson: packageJson({ [member]: {} }) }))).toEqual({
        status: 422,
        code: 'install-effect',
        member: 'package.json',
      })
    }
  )

  it('refuses a binding.gyp at the root, which npm builds unasked', async () => {
    expect(await outcome(upload({ files: { 'binding.gyp': '{}' } }))).toEqual({
      status: 422,
      code: 'install-effect',
      member: 'package.json',
    })
  })

  it('takes a binding.gyp below the root', async () => {
    expect(await outcome(upload({ files: { 'lib/binding.gyp': '{}' } }))).toEqual(
      expect.objectContaining({ paths: ['index.mjs', 'lib/binding.gyp', 'package.json'] })
    )
  })
})
