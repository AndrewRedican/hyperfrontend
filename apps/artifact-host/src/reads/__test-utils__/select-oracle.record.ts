/**
 * Records node-semver's answers to the ranges the host's selection is held to, and rewrites `select-oracle.ts` beside this file, which the workspace formatter then lays out.
 *
 * Record: `npm install --prefix <scratch> semver@7.8.5`, then `HF_TEST_WORKSPACE_ROOT=$PWD node --import file://$PWD/libs/testing/src/hooks/index.ts apps/artifact-host/src/reads/__test-utils__/select-oracle.record.ts <scratch>/node_modules/semver`.
 * Fuzz, which writes nothing: add `--fuzz <cases> --seed <seed> --host <module>`, naming a module that exports `readRange` and `selectHighest`, and
 * run it with the testing hooks so the module's imports resolve; it prints how many ranges the module accepts, how many of those node-semver
 * refuses and how many select another version.
 *
 * @module service-artifact-host/reads/__test-utils__/select-oracle.record
 */

import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  ADVERSARIAL_SEED,
  CLEAN_PRERELEASES_RECORDED,
  CLEAN_SEED,
  POOL,
  PRERELEASE_WRITTEN,
  ROWS,
  WRITTEN,
  draw,
  drawCase,
} from './select-oracle.generate'

/** The part of node-semver the recorder calls. */
interface NodeSemver {
  /** The normalised range, or null for one node-semver refuses. */
  validRange(range: string): string | null
  /** The highest version the range admits, or null. */
  maxSatisfying(versions: readonly string[], range: string): string | null
}

/** The part of node-semver's manifest the recorder reads. */
interface PackageManifest {
  /** Its version, for the module comment. */
  readonly version: string
}

/** The part of the host's selection the fuzz calls. */
interface HostSelection {
  /** The parsed range, or null for one the host refuses. */
  readRange(values: readonly string[]): unknown
  /** The highest version the parsed range admits, or null. */
  selectHighest(range: unknown, versions: readonly string[]): string | null
}

/**
 * Asks node-semver one case, as `npm install` would.
 *
 * @param semver - node-semver.
 * @param range - The range as a query would carry it.
 * @param versions - The versions it is asked of.
 * @returns The normalised range or null, and the selected version or null.
 */
function npmAnswer(semver: NodeSemver, range: string, versions: readonly string[]): readonly [string | null, string | null] {
  let valid: string | null
  try {
    valid = semver.validRange(range)
  } catch {
    valid = null
  }
  return [valid, valid === null ? null : semver.maxSatisfying(versions, range)]
}

/**
 * Quotes a text for the module the recorder writes: every text it writes is printable ASCII.
 *
 * @param text - The text, or null.
 * @returns A single-quoted literal, or `null`.
 */
function literal(text: string | null): string {
  return text === null ? 'null' : `'${text.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\t', '\\t')}'`
}

/**
 * Writes the table module.
 *
 * @param semver - node-semver.
 * @param version - node-semver's version, for the module comment.
 * @returns The module's source.
 */
function tableSource(semver: NodeSemver, version: string): string {
  const generated = (seed: number, clean: boolean): string[] => {
    const random = draw(seed)
    const rows: string[] = []
    while (rows.length < ROWS) {
      const row = drawCase(random, clean, CLEAN_PRERELEASES_RECORDED)
      const [valid, max] = npmAnswer(semver, row.range, row.versions)
      rows.push(`  ${literal([row.range, row.mask, valid ?? '', max ?? ''].join('\t'))},`)
    }
    return rows
  }
  const written = WRITTEN.map(([range, versions]) => {
    const [valid, max] = npmAnswer(semver, range, versions)
    return `  [${literal(range)}, [${versions.map(literal).join(', ')}], ${literal(valid)}, ${literal(max)}],`
  })
  return [
    '/**',
    ` * node-semver ${version}'s answers, with default options, to the ranges the host's selection is held to: \`validRange\` (null for a refused range) and`,
    ` * \`maxSatisfying\` over each row's versions. The generated rows come from seeds ${CLEAN_SEED} (clean) and ${ADVERSARIAL_SEED} (adversarial).`,
    ` * Recorded with \`npm install --prefix <scratch> semver@${version}\`, then`,
    ' * `HF_TEST_WORKSPACE_ROOT=$PWD node --import file://$PWD/libs/testing/src/hooks/index.ts apps/artifact-host/src/reads/__test-utils__/select-oracle.record.ts <scratch>/node_modules/semver`, which rewrites this file, then the workspace formatter.',
    ' *',
    ' * @module service-artifact-host/reads/__test-utils__/select-oracle',
    ' */',
    '',
    "/** A generated row, one line of four fields joined by tabs: the range, its versions as a hexadecimal mask over the pool, node-semver's normalised range and its selection, the last two empty for null. */",
    'export type GeneratedRow = string',
    '',
    "/** A written row: the range, its versions, node-semver's normalised range and its selection. */",
    'export type WrittenRow = readonly [range: string, versions: readonly string[], valid: string | null, selected: string | null]',
    '',
    "/** The versions a generated row's mask selects from, bit 0 first. */",
    `export const ORACLE_POOL: readonly string[] = [${POOL.map(literal).join(', ')}]`,
    '',
    '/** Rows of clean ranges, which the host mostly accepts: they hold the selection. */',
    'export const CLEAN_ROWS: readonly GeneratedRow[] = [',
    ...generated(CLEAN_SEED, true),
    ']',
    '',
    '/** Rows of adversarial ranges, the classes where versioning and npm were found to differ: they hold the refusals. */',
    'export const ADVERSARIAL_ROWS: readonly GeneratedRow[] = [',
    ...generated(ADVERSARIAL_SEED, false),
    ']',
    '',
    "/** Rows written by hand: every range a measurement found the two readers part on, and the ranges of the built service's suite. */",
    'export const WRITTEN_ROWS: readonly WrittenRow[] = [',
    ...written,
    ']',
    '',
  ].join('\n')
}

/**
 * Runs the generator over many cases against a module of the host's selection, and counts where it parts from node-semver.
 *
 * @param semver - node-semver.
 * @param host - The host's selection.
 * @param cases - How many cases, half clean with prereleases and half adversarial.
 * @param seed - The seed of the generator, so a run can be repeated.
 * @returns One line of counts, then up to ten examples of each disagreement.
 */
function fuzz(semver: NodeSemver, host: HostSelection, cases: number, seed: number): string {
  const random = draw(seed)
  const counts = { cases, accepted: 0, acceptedClean: 0, prerelease: 0, both: 0, oursAlone: 0, differs: 0 }
  const examples: string[] = []
  for (let index = 0; index < cases; index++) {
    const clean = index % 2 === 0
    const { range, versions } = drawCase(random, clean, true)
    const ours = host.readRange([range])
    if (ours !== null) {
      counts.accepted += 1
      counts.acceptedClean += clean ? 1 : 0
      counts.prerelease += PRERELEASE_WRITTEN.test(range) ? 1 : 0
      const [valid, max] = npmAnswer(semver, range, versions)
      if (valid === null) {
        counts.oursAlone += 1
        examples.push(`ours alone: ${range}`)
      } else {
        counts.both += 1
        const selected = host.selectHighest(ours, versions)
        if (selected !== max) {
          counts.differs += 1
          examples.push(`differs: ${range} ours ${selected} npm ${max}`)
        }
      }
    }
  }
  return [
    `cases=${counts.cases} accepted=${counts.accepted} acceptedClean=${counts.acceptedClean} prerelease=${counts.prerelease} both=${counts.both} oursAlone=${counts.oursAlone} differs=${counts.differs}`,
    ...examples.slice(0, 20),
  ].join('\n')
}

/**
 * Reads the value that follows a flag of the command line.
 *
 * @param argv - The arguments after the script.
 * @param flag - The flag, such as `--seed`.
 * @returns The value, or undefined where the flag is absent.
 */
function flagValue(argv: readonly string[], flag: string): string | undefined {
  const at = argv.indexOf(flag)
  return at === -1 ? undefined : argv[at + 1]
}

const argv = process.argv.slice(2)
const semverPath = argv[0]
if (semverPath === undefined) {
  process.stderr.write('usage: select-oracle.record.ts <path to semver> [--fuzz <cases> --seed <seed> --host <module>]\n')
  process.exit(2)
}
const semver = createRequire(import.meta.url)(semverPath) as NodeSemver
const semverVersion = (createRequire(import.meta.url)(join(semverPath, 'package.json')) as PackageManifest).version
const cases = flagValue(argv, '--fuzz')
if (cases === undefined) {
  writeFileSync(join(dirname(fileURLToPath(import.meta.url)), 'select-oracle.ts'), tableSource(semver, semverVersion))
  process.stdout.write(`recorded ${ROWS * 2 + WRITTEN.length} rows against semver ${semverVersion}\n`)
} else {
  const host = (await import(pathToFileURL(flagValue(argv, '--host') ?? '').href)) as HostSelection
  process.stdout.write(`${fuzz(semver, host, Number(cases), Number(flagValue(argv, '--seed') ?? '1'))}\n`)
}
