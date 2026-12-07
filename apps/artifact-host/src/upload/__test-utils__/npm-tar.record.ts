import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, sep } from 'node:path'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createReleaseManifest, serializeReleaseManifest } from '@hyperfrontend/server/manifest'
import { createTempDir } from '@hyperfrontend/testing/fs'
import { differentialCases } from './tar-corpus'

/** The part of pacote the recorder calls. */
interface Pacote {
  /** Unpacks a package spec into a directory, as `npm install` does. */
  extract(spec: string, destination: string, options: Readonly<Record<string, unknown>>): Promise<unknown>
}

/** One installed file: its path, size and SHA-256. */
type Installed = readonly [string, number, string]

/** What npm installed from an archive. */
interface InstalledFiles {
  /** Each file, in order of its path. */
  readonly files: Installed[]
}

/** An error that carries a code, as npm's do. */
interface CodedError {
  /** The code, where the error has one. */
  readonly code?: string
}

/** A package manifest, as far as its version. */
interface Versioned {
  /** The package's version. */
  readonly version: string
}

// note: The fixed package npm packs for the corpus: a path that splits at a slash, a long basename, a path that splits nowhere, a path that is not ASCII, an empty file and a bin.
const FIXED_FILES: Readonly<Record<string, string>> = {
  'package.json': `${stringify({ name: 'npm-tar-fixed', version: '1.0.0', bin: { fixed: 'bin/fixed.js' } }, null, 2)}\n`,
  'bin/fixed.js': '#!/usr/bin/env node\n',
  [`${'p'.repeat(60)}/${'q'.repeat(59)}.js`]: 'split\n',
  [`${'b'.repeat(120)}.js`]: 'basename\n',
  [`${'w'.repeat(197)}.js`]: 'wide\n',
  'd\u00e9/\u00e9.js': 'accent\n',
  'empty.txt': '',
}

/**
 * Lists every file below a directory with its size and SHA-256, in code point order of its path.
 *
 * @param root - The directory.
 * @returns The files.
 */
function listInstalled(root: string): Installed[] {
  const found: Installed[] = []
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) {
        walk(path)
      } else {
        const bytes = readFileSync(path)
        found.push([relative(root, path).split(sep).join('/'), bytes.length, createHash('sha256').update(bytes).digest('hex')])
      }
    }
  }
  walk(root)
  return found.sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
}

/**
 * Unpacks an archive with npm's own pacote and answers what it installed, or the code of its error.
 *
 * @param pacote - npm's pacote.
 * @param archive - The archive's path.
 * @param destination - Where it is unpacked.
 * @param cache - A cache directory of the recorder's own.
 * @returns The installed files, or the error's code.
 */
async function install(pacote: Pacote, archive: string, destination: string, cache: string): Promise<unknown> {
  try {
    await pacote.extract(`file:${archive}`, destination, { cache })
    return { files: listInstalled(destination) }
  } catch (error) {
    return { error: (error as CodedError).code ?? 'unknown' }
  }
}

/**
 * Writes the fixed package with its release manifest and packs it with the npm on the path.
 *
 * @param directory - A directory of the recorder's own.
 * @returns The packed tarball's bytes.
 */
function packFixed(directory: string): Buffer {
  const root = join(directory, 'fixed')
  for (const [path, text] of entries(FIXED_FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const manifest = createReleaseManifest({ root, name: 'npm-tar-fixed', version: '1.0.0' })
  writeFileSync(join(root, 'hf-release.json'), serializeReleaseManifest(manifest))
  const output = join(directory, 'packed')
  mkdirSync(output)
  execFileSync('npm', ['pack', '--ignore-scripts', '--pack-destination', output], { cwd: root, stdio: 'ignore' })
  return readFileSync(join(output, 'npm-tar-fixed-1.0.0.tgz'))
}

/**
 * Records npm's answer for every archive of the corpus and for its own archive of the fixed package, and rewrites the recorded module beside
 * this file.
 */
async function record(): Promise<void> {
  const npmRoot = join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'npm')
  const npmVersion = (parse(readFileSync(join(npmRoot, 'package.json'), 'utf8')) as Versioned).version
  const tarVersion = (parse(readFileSync(join(npmRoot, 'node_modules', 'tar', 'package.json'), 'utf8')) as Versioned).version
  const pacote = createRequire(join(npmRoot, 'package.json'))('pacote') as Pacote
  const temp = createTempDir({ prefix: 'npm-tar-record-' })
  const directory = temp.path
  const cache = join(directory, 'cache')
  mkdirSync(cache, { recursive: true })
  const answers: string[] = []
  try {
    for (const { id, archive } of differentialCases()) {
      writeFileSync(join(directory, `${id}.tgz`), archive)
      const answer = await install(pacote, join(directory, `${id}.tgz`), join(directory, 'out', id), cache)
      answers.push(`  '${id}': ${stringify(answer)},`)
    }
    const packed = packFixed(directory)
    writeFileSync(join(directory, 'own.tgz'), packed)
    const own = (await install(pacote, join(directory, 'own.tgz'), join(directory, 'out', 'own'), cache)) as InstalledFiles
    const date = createDate().toISOString().slice(0, 10)
    const source = [
      `// note: What npm ${npmVersion} (node-tar ${tarVersion}) installed from each archive of the corpus through pacote.extract, recorded on ${process.platform} on ${date}.`,
      '// how: rewritten from the workspace root by `HF_TEST_WORKSPACE_ROOT=$PWD node --import file://$PWD/libs/testing/src/hooks/index.ts apps/artifact-host/src/upload/__test-utils__/npm-tar.record.ts` when npm ships another node-tar or a case is added.',
      '',
      '/** One installed file: its package path, size and SHA-256. */',
      'export type RecordedFile = readonly [string, number, string]',
      '',
      '/** The files npm installed from an archive. */',
      'export interface RecordedFiles {',
      '  /** Each file, in order of its path. */',
      '  readonly files: readonly RecordedFile[]',
      '}',
      '',
      '/** The error npm refused an archive with. */',
      'export interface RecordedError {',
      '  /** The code of the error. */',
      '  readonly error: string',
      '}',
      '',
      '/** What npm made of one archive: the files it installed, or the code of its error. */',
      'export type RecordedAnswer = RecordedFiles | RecordedError',
      '',
      "/** npm's answer for each case of the corpus, by its id. */",
      'export const NPM_TAR_ANSWERS: Readonly<Record<string, RecordedAnswer>> = {',
      ...answers,
      '}',
      '',
      "/** npm's own archive of the fixed package, which carries its release manifest, as base64 of the `.tgz`. */",
      `export const NPM_OWN_ARCHIVE = '${packed.toString('base64')}'`,
      '',
      '/** What npm installs from its own archive. */',
      `export const NPM_OWN_INSTALLED: readonly RecordedFile[] = ${stringify(own.files)}`,
      '',
    ].join('\n')
    const recorded = join(import.meta.dirname, 'npm-tar.recorded.ts')
    writeFileSync(recorded, source)
    // why: the recorded module is written as plain JSON values and left to the workspace's formatter, which the workspace root holds
    execFileSync(join(process.env['HF_TEST_WORKSPACE_ROOT'] ?? '.', 'node_modules', '.bin', 'prettier'), ['--write', recorded], {
      stdio: 'ignore',
    })
  } finally {
    temp.remove()
  }
}

void record()
