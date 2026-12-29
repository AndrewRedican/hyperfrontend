/**
 * What npm asks of a person before the main run can publish a package. The run publishes as a trusted publisher, which cannot
 * create a name and is attached only by someone who passes two-factor authentication: a name the registry has never seen is
 * created by staging a stub from a login, and its publisher is attached after.
 *
 * @module release/trust
 */

import type { NameProbe, ReleasingPackage } from '../pipeline/registry'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { Presence } from '../pipeline/registry'

/** The command a person runs, from the workspace root. */
export const TRUST_COMMAND = 'node --import ./libs/workspace/src/hooks/index.ts tools/pipeline/bin/pipeline.ts trust'

/** The version of the stub staged to create a name: the one no package releases. */
const STUB_VERSION = '0.0.0'

/** How long a publisher has to publish before npm expires it. */
const EXPIRY = 'npm expires a publisher that has not published within two days: merge, or run main again, before then.'

/** What npm printed, and whether it succeeded. */
export interface CapturedNpm {
  /** Whether npm exited with zero. */
  readonly ok: boolean
  /** Its standard output. */
  readonly stdout: string
}

/** How npm is run. */
export interface TrustNpm {
  /** Runs npm on the terminal, the only place it asks for two-factor authentication; true when it exited with zero. */
  readonly onTerminal: (args: readonly string[], cwd: string) => boolean
  /** Runs npm and keeps its standard output, for a command that asks for no authentication or follows one that did. */
  readonly captured: (args: readonly string[], cwd: string) => CapturedNpm
}

/** One run of the command. */
export interface TrustRun {
  /** The libraries that release. */
  readonly releasing: readonly ReleasingPackage[]
  /** The projects whose publisher is made again whether or not npm has seen their name. */
  readonly named: readonly string[]
  /** How the registry is asked about a name. */
  readonly probe: NameProbe
  /** The repository the publisher names, as `owner/name`. */
  readonly repository: string
  /** The file name of the workflow the publisher names. */
  readonly workflow: string
  /** Whether the commands are only shown. */
  readonly dryRun: boolean
  /** How npm is run. */
  readonly npm: TrustNpm
  /** Writes a manifest to a new directory outside the workspace and answers the directory. */
  readonly stubDirectory: (manifest: string) => string
  /** A directory outside the workspace, where npm reads no manifest and no configuration of the repository. */
  readonly home: string
  /** Writes a line. */
  readonly say: (line: string) => void
  /** Waits between two packages, as npm asks of anyone who configures several. */
  readonly pause: () => Promise<void>
}

/**
 * The manifest of the stub that is staged to create a name. It is never approved, so no one can install it.
 *
 * @param name - The package name
 * @returns The manifest's text
 *
 * @example The stub of a new package
 * ```typescript
 * stubManifest('@acme/widgets')
 * // => '{\n  "name": "@acme/widgets",\n  "version": "0.0.0",\n  "description": "Holds the name until its first release. Never approved."\n}'
 * ```
 */
export function stubManifest(name: string): string {
  return stringify({ name, version: STUB_VERSION, description: 'Holds the name until its first release. Never approved.' }, null, 2)
}

/**
 * The arguments that attach a package's trusted publisher: this repository's main workflow, allowed to publish.
 *
 * @param name - The package name
 * @param repository - The repository, as `owner/name`
 * @param workflow - The workflow's file name
 * @returns The arguments after `npm`
 *
 * @example The publisher of one package
 * ```typescript
 * attachArguments('@acme/widgets', 'acme/widgets', 'ci-main.yml')
 * // => ['trust', 'github', '@acme/widgets', '--repo', 'acme/widgets', '--file', 'ci-main.yml', '--allow-publish', '--yes']
 * ```
 */
export function attachArguments(name: string, repository: string, workflow: string): string[] {
  return ['trust', 'github', name, '--repo', repository, '--file', workflow, '--allow-publish', '--yes']
}

/**
 * The id npm gave the version it staged, read from what `npm stage publish --json` printed.
 *
 * @param stdout - What npm printed
 * @param name - The package staged
 * @returns The id, or null when npm printed none
 *
 * @example A staged stub
 * ```typescript
 * stageIdOf('{ "@acme/widgets": { "version": "0.0.0", "stageId": "0b9d6e5c-6a53-4c5e-9d3a-1f2e3d4c5b6a" } }', '@acme/widgets')
 * // => '0b9d6e5c-6a53-4c5e-9d3a-1f2e3d4c5b6a'
 * ```
 */
export function stageIdOf(stdout: string, name: string): string | null {
  try {
    const id: unknown = parse(stdout)?.[name]?.stageId
    return typeof id === 'string' ? id : null
  } catch {
    return null
  }
}

/**
 * The ids of the publishers `npm trust list --json` printed. npm prints one object per publisher and nothing for a package that
 * has none.
 *
 * @param stdout - What npm printed
 * @returns The ids, in the order printed
 *
 * @example One publisher
 * ```typescript
 * publisherIdsOf('{\n  "id": "412f3e6f-b709-430d-81c8-865103ca54bb",\n  "type": "github"\n}')
 * // => ['412f3e6f-b709-430d-81c8-865103ca54bb']
 * ```
 */
export function publisherIdsOf(stdout: string): string[] {
  return (stdout.match(/"id":\s*"[^"]+"/g) ?? []).map((pair) => parse(`{${pair}}`).id as string)
}

/**
 * What a plan says when libraries are about to release under names the registry has never seen, as one line.
 *
 * @param unseen - The libraries
 * @returns One sentence naming the packages and the command
 *
 * @example One new package
 * ```typescript
 * unseenWarning([{ project: 'lib-widgets', name: '@acme/widgets' }]).split('.')[0]
 * // => 'npm has never seen @acme/widgets'
 * ```
 */
export function unseenWarning(unseen: readonly ReleasingPackage[]): string {
  return `npm has never seen ${unseen.map((library) => library.name).join(', ')}. The main run cannot create a name: on the day of the merge, from a terminal logged in to npm, run \`${TRUST_COMMAND}\`.`
}

/**
 * What a plan's summary says of the libraries about to release under names the registry has never seen.
 *
 * @param unseen - The libraries
 * @returns The Markdown lines, or none when the registry has seen every name
 *
 * @example Nothing to say
 * ```typescript
 * unseenLines([])
 * // => []
 * ```
 */
export function unseenLines(unseen: readonly ReleasingPackage[]): string[] {
  if (unseen.length === 0) return []
  return [
    '### npm has never seen',
    '',
    ...unseen.map((library) => `- \`${library.name}\` (${library.project})`),
    '',
    'The main run publishes as a trusted publisher, which cannot create a name. Until each name exists and carries its publisher, its publish fails and holds back the packages that depend on it. Once, from a terminal logged in to npm:',
    '',
    '```bash',
    TRUST_COMMAND,
    '```',
    '',
    `${EXPIRY} So run it on the day of the merge.`,
    '',
  ]
}

/**
 * Runs one npm command on the terminal, or only shows it on a dry run.
 *
 * @param run - How npm is reached, what the publisher names and whether commands are only shown
 * @param args - The arguments after `npm`
 * @returns False when npm failed, which is said
 */
function step(run: TrustRun, args: readonly string[]): boolean {
  run.say(`  npm ${args.join(' ')}`)
  if (run.dryRun || run.npm.onTerminal(args, run.home)) return true
  run.say(`npm ${args[0]} ${args[1]} failed. Nothing after it was run.`)
  return false
}

/**
 * Stages the stub that creates a name.
 *
 * @param run - How npm is reached, what the publisher names and whether commands are only shown
 * @param name - The package name
 * @returns The id of the staged stub, null when npm named none, or false when npm failed
 */
function reserve(run: TrustRun, name: string): string | null | false {
  const args = ['stage', 'publish', '--access', 'public', '--json']
  run.say(`  npm ${args.join(' ')}`)
  if (run.dryRun) return '<stage-id>'
  const staged = run.npm.captured(args, run.stubDirectory(stubManifest(name)))
  if (staged.ok) return stageIdOf(staged.stdout, name)
  run.say('npm stage publish failed. Nothing after it was run.')
  return false
}

/**
 * Creates a name the registry has never seen and attaches its publisher: a stub is staged, which makes the name, and rejected
 * once the publisher is there.
 *
 * @param run - How npm is reached, what the publisher names and whether commands are only shown
 * @param name - The package name
 * @returns False when a command failed
 */
function introduce(run: TrustRun, name: string): boolean {
  run.say(`${name}: npm has never seen it. A staged stub creates the name, and is rejected once the publisher is attached.`)
  const stageId = reserve(run, name)
  if (stageId === false || !step(run, attachArguments(name, run.repository, run.workflow))) return false
  if (stageId !== null) return step(run, ['stage', 'reject', stageId])
  run.say(`npm did not say which version it staged: reject the stub of ${name} on npmjs.com, under Staged Packages.`)
  return true
}

/**
 * The ids of the publishers a package has. npm lists them only to someone who passed two-factor authentication, and asks for it
 * only on a terminal, so a refusal is answered by listing once on the terminal and reading again.
 *
 * @param run - How npm is reached, what the publisher names and whether commands are only shown
 * @param name - The package name
 * @returns The ids, or null when npm would not list them
 */
function listed(run: TrustRun, name: string): string[] | null {
  const args = ['trust', 'list', name, '--json']
  const first = run.npm.captured(args, run.home)
  if (first.ok) return publisherIdsOf(first.stdout)
  run.say(
    'npm lists a publisher only after two-factor authentication. Confirm in the browser, and allow the minutes it offers without asking again.'
  )
  if (!step(run, ['trust', 'list', name])) return null
  const second = run.npm.captured(args, run.home)
  if (second.ok) return publisherIdsOf(second.stdout)
  run.say(`npm would not list the publisher of ${name}. Nothing after it was run.`)
  return null
}

/**
 * Makes a package's publisher again: npm keeps one for a package, so the one it has is revoked first.
 *
 * @param run - How npm is reached, what the publisher names and whether commands are only shown
 * @param name - The package name
 * @returns False when a command failed
 */
function renew(run: TrustRun, name: string): boolean {
  run.say(`${name}: making its publisher again.`)
  if (run.dryRun) run.say(`  npm trust revoke ${name} --id <id>, for the publisher \`npm trust list ${name}\` shows`)
  const ids = run.dryRun ? [] : listed(run, name)
  if (ids === null || !ids.every((id) => step(run, ['trust', 'revoke', name, '--id', id]))) return false
  return step(run, attachArguments(name, run.repository, run.workflow))
}

/**
 * Gives every releasing library npm has never seen its name and its publisher, and makes the publisher of each named project
 * again. It stops at the first command npm fails.
 *
 * @param run - The libraries, the projects named, and how npm and the registry are reached
 * @returns True when everything asked for was done, or shown on a dry run
 *
 * @example Showing what a new package needs
 * ```typescript
 * await establishTrust({ ...run, named: [], dryRun: true })
 * // says, for a library the registry answers 404 for:
 * //   npm stage publish --access public --json
 * //   npm trust github @acme/widgets --repo acme/widgets --file ci-main.yml --allow-publish --yes
 * //   npm stage reject <stage-id>
 * ```
 */
export async function establishTrust(run: TrustRun): Promise<boolean> {
  const strangers = run.named.filter((project) => !run.releasing.some((library) => library.project === project))
  if (strangers.length > 0) {
    run.say(
      `${strangers.join(', ')}: no library that releases. Those that do: ${run.releasing.map((library) => library.project).join(', ')}.`
    )
    return false
  }
  const answers = await promiseAll(run.releasing.map((library) => run.probe(library.name)))
  const asked = run.releasing.map((library, index) => ({ library, answer: answers[index], named: run.named.includes(library.project) }))
  const unanswered = asked.filter((item) => item.named && item.answer === Presence.Unknown)
  if (unanswered.length > 0) {
    run.say(`npm could not be asked about ${unanswered.map((item) => item.library.name).join(', ')}. Nothing was changed.`)
    return false
  }
  const work = asked.filter((item) => item.named || item.answer === Presence.Absent)
  if (work.length === 0) {
    run.say('npm has seen the name of every library that releases. Name a project to make its publisher again.')
    return true
  }
  if (!run.dryRun && !run.npm.onTerminal(['whoami'], run.home)) {
    run.say('Log in to npm first: npm login')
    return false
  }
  for (const [index, item] of work.entries()) {
    if (index > 0 && !run.dryRun) await run.pause()
    const done = item.answer === Presence.Absent ? introduce(run, item.library.name) : renew(run, item.library.name)
    if (!done) return false
  }
  run.say(run.dryRun ? 'Nothing was run.' : EXPIRY)
  return true
}
