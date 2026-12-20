/**
 * The version check of a change request: each library the change reaches is asked whether its
 * version is the one its commits call for, and a change request with a library that is not gets a
 * note saying how to fix it. The note is a convenience and the check is the gate: a note that cannot
 * be removed or written is a warning, and the outcome is the versions' alone.
 *
 * @module release/version-check
 */

import type { CommandOptions, CommandResult } from '../pipeline/execute'
import { taskCommand } from '../pipeline/commands'

/** What a library's check ended as: its version is the one called for, it needed none, or it is not. */
export type VersionVerdict = 'valid' | 'skipped' | 'invalid'

/** How a library's check ran. */
export interface CheckRun {
  /** The exit code, or null where the check did not run to an exit. */
  readonly exitCode: number | null
  /** What it printed, standard output and error together. */
  readonly output: string
}

/** The note the check keeps on the change request. */
export interface VersionNote {
  /** The branch the change is on, which the note tells the author to pull. */
  readonly branch: string
  /** Replaces the note, or removes it with null. */
  set(body: string | null): Promise<void>
}

/** What the version check needs. */
export interface VersionCheckOptions {
  /** Selects the libraries with a version check the change reaches; asked once the stale note is removed. */
  readonly projects: () => readonly string[]
  /** Runs one library's check. */
  readonly check: (project: string) => Promise<CheckRun>
  /** The note, or the reason no note can be kept. */
  readonly note: VersionNote | string
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
  /** Writes a warning. */
  readonly warn: (line: string) => void
}

/** The target whose run checks a library's version. */
const VERSION_TARGET = 'version-check'

/** What a check prints when it found the version its commits call for: the executor's verdict under `--verbose=true`. */
const MATCHES = /version.*matches expected/

/**
 * What a library's check ended as.
 *
 * @param run - Its exit code and output
 * @returns Valid for an exit of 0 with the verdict that the version matches, skipped for any other exit of 0, else invalid
 *
 * @example
 * ```typescript
 * versionVerdict({ exitCode: 0, output: 'lib-a: version 1.2.0 matches expected 1.2.0' }) // => 'valid'
 * versionVerdict({ exitCode: 0, output: 'lib-a: no release due' }) // => 'skipped'
 * versionVerdict({ exitCode: 1, output: 'lib-a: version 1.1.0, expected 1.2.0' }) // => 'invalid'
 * ```
 */
export function versionVerdict(run: CheckRun): VersionVerdict {
  if (run.exitCode !== 0) return 'invalid'
  return MATCHES.test(run.output) ? 'valid' : 'skipped'
}

/** Runs a command to its end; `runCommand` of the pipeline's executor. */
export type RunCommand = (command: readonly string[], options: CommandOptions) => Promise<CommandResult>

/** How a library's check is run. */
export interface CheckerOptions {
  /** The workspace root, absolute. */
  readonly root: string
  /** The variables the check never sees: the job's credentials, which it needs none of. */
  readonly withhold: readonly string[]
  /** Runs the command. */
  readonly run: RunCommand
}

/**
 * How each library's check runs: `hf run <library>:version-check --verbose=true` as a child, with no shell and without the credentials.
 *
 * @param options - The workspace root, the variables withheld and how a command runs
 * @returns The check of one library
 *
 * @example
 * ```typescript
 * const check = versionChecker({ root, withhold: ['GITHUB_TOKEN'], run: runCommand })
 * await check('lib-a') // => { exitCode: 0, output: 'lib-a: version 1.2.0 matches expected 1.2.0' }
 * ```
 */
export function versionChecker(options: CheckerOptions): (project: string) => Promise<CheckRun> {
  const { root, withhold, run } = options
  return async (project) => {
    const ended = await run([...taskCommand(`${project}:${VERSION_TARGET}`), '--verbose=true'], { cwd: root, withhold })
    return { exitCode: ended.exitCode, output: ended.output }
  }
}

/** A library whose version is not the one called for, with what its check printed. */
export interface InvalidVersion {
  /** The library. */
  readonly project: string
  /** What its check printed. */
  readonly output: string
}

/**
 * The note on a change request with libraries whose versions are not the ones called for.
 *
 * @param invalid - Those libraries, each with what its check printed
 * @param branch - The branch the change is on
 * @returns The note's Markdown, without the marker the note is found by
 *
 * @example
 * ```typescript
 * versionNote([{ project: 'lib-a', output: 'version 1.1.0, expected 1.2.0' }], 'feature/login')
 * // => '## ❌ Version Check Failed\n\n**Libraries with version issues:** lib-a\n...'
 * ```
 */
export function versionNote(invalid: readonly InvalidVersion[], branch: string): string {
  return [
    '## ❌ Version Check Failed',
    '',
    `**Libraries with version issues:** ${invalid.map((item) => item.project).join(', ')}`,
    '',
    '### How to Fix',
    '',
    `1. Pull latest: \`git pull origin ${branch}\``,
    '2. Push with the command that bumps the libraries that are due, commits the bump and pushes:',
    '   ```bash',
    '   npx hf push',
    '   ```',
    '',
    'A plain `git push` is refused by the pre-push hook while a bump is due; this comment means the hook was skipped or not installed (`npm install` installs it).',
    '',
    '---',
    '',
    '<details>',
    '<summary>Validation Details</summary>',
    '',
    invalid.map((item) => `### ${item.project}\n\`\`\`\n${item.output.trimEnd()}\n\`\`\``).join('\n\n'),
    '',
    '</details>',
    '',
    '---',
    '*This validation ensures version bumps are applied locally before merge.*',
  ].join('\n')
}

/**
 * Keeps the note, or warns that it could not.
 *
 * @param note - The note, or the reason none can be kept
 * @param body - The note's text, or null to remove it
 * @param warn - Writes a warning
 * @returns Resolves once the note is kept or the warning written
 */
async function keepNote(note: VersionNote | string, body: string | null, warn: (line: string) => void): Promise<void> {
  if (typeof note === 'string') {
    warn(`the version-check note is not kept: ${note}`)
    return
  }
  try {
    await note.set(body)
  } catch (error) {
    warn(
      `the version-check note could not be ${body === null ? 'removed' : 'written'}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

/**
 * Checks the version of every library the change reaches: the stale note removed first, each library's check run in turn, and the
 * note written where any version is not the one called for.
 *
 * @param options - The libraries, how each is checked, the note and where lines go
 * @returns True when no version is invalid
 *
 * @example
 * ```typescript
 * const passed = await versionCheck({ projects: () => ['lib-a'], check, note, say, warn })
 * process.exitCode = passed ? 0 : 1
 * ```
 */
export async function versionCheck(options: VersionCheckOptions): Promise<boolean> {
  const { check, note, say, warn } = options
  // why: removed before the selection, so a selection that fails leaves no note of an earlier failure
  await keepNote(note, null, warn)
  const projects = options.projects()
  if (projects.length === 0) {
    say('No affected libraries with a version-check target')
    return true
  }
  say(`Affected libraries: ${projects.join(' ')}`)
  const invalid: InvalidVersion[] = []
  for (const project of projects) {
    say(`Checking ${project}...`)
    const run = await check(project)
    const verdict = versionVerdict(run)
    if (verdict === 'valid') say(`  ✓ ${project}: version valid`)
    else if (verdict === 'skipped') say(`  ○ ${project}: skipped (no changes needed)`)
    else {
      say(`  ✗ ${project}: version mismatch`)
      for (const line of run.output.trimEnd().split(/\r?\n/)) say(`    ${line}`)
      invalid.push({ project, output: run.output })
    }
  }
  if (invalid.length === 0) {
    say('✅ All version checks passed')
    return true
  }
  say(`❌ Version validation failed for: ${invalid.map((item) => item.project).join(', ')}`)
  if (typeof note !== 'string') await keepNote(note, versionNote(invalid, note.branch), warn)
  return false
}
