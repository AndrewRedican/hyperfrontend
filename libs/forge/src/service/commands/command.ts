import type { RestoreOptions } from '../backup/restore'
import type { ForgeOptions } from '../runtime'
import type { ForgeOwner, ForgeSettings } from '../settings'
import type { OwnerTokenScope } from './token'
import { statSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { restoreForge } from '../backup/restore'
import { directoryBackupStore } from '../backup/store'
import { runForge } from '../define'
import { tenantOf } from '../settings'
import { isReadmeWorker } from '../web/readme-worker'
import { FORGE_USAGE, parseForgeArgs } from './args'
import { findReadmeParser, handReadmeParser, serveHandedParser } from './readme-parser'
import { readSettingsFile } from './settings-file'
import { issueOwnerToken } from './token'

/** What the command line is run with. */
export interface ForgeCommandOptions {
  /** The arguments after the command's own name. */
  readonly argv: readonly string[]
  /** The module that calls this, as `new URL(import.meta.url)`: the README render worker is started on it, and the linter is looked for from it. */
  readonly module: URL
}

/** A stream the command writes to. */
export interface ForgeCommandOutput {
  /** Writes text. */
  write(text: string): unknown
}

/** The process as the command uses it. The global `process` is one, and stands in for every member left out. */
export interface ForgeCommandProcess {
  /** The environment: `FORGE_DATA_DIR` for a token, and `FORGE_GIT` for a restore. */
  readonly env?: Readonly<Record<string, string | undefined>>
  /** Standard output. */
  readonly stdout?: ForgeCommandOutput
  /** Standard error. */
  readonly stderr?: ForgeCommandOutput
  /** Answers the working directory. */
  cwd?(): string
  /** Sets the process's file mode mask. */
  umask?(mask: number): unknown
}

/** The boundaries of the command, defaulted for production. */
export interface ForgeCommandDeps {
  /** The process; the global `process` when omitted. */
  readonly process?: ForgeCommandProcess
  /** Runs an instance as the whole of the process and answers its exit code; `runForge` when omitted. */
  readonly run?: (options: ForgeOptions) => Promise<number>
}

// note: The exit codes beside the runner's 0 and 1: a command line that cannot be run, and a configuration that cannot be used, which is the runner's code for a variable that is missing or malformed. Both as sysexits.h numbers them.
const EXIT_USAGE = 64
const EXIT_CONFIG = 78

/** The process with every member present. */
type CommandHost = Required<ForgeCommandProcess>

/** One run of a command. */
interface CommandRun {
  /** The value of each option given. */
  readonly options: Readonly<Record<string, string>>
  /** The settings the file holds. */
  readonly settings: ForgeSettings
  /** The module that called the command. */
  readonly module: URL
  /** The process. */
  readonly host: CommandHost
  /** Runs an instance. */
  readonly run: (options: ForgeOptions) => Promise<number>
}

// note: The characters a terminal may act on or not show: controls, formats and the two separators of lines.
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

/**
 * Fills in the process.
 *
 * @param given - What the caller brought.
 * @returns The process, the global one's members where the caller brought none.
 */
function hostOf(given: ForgeCommandProcess): CommandHost {
  return {
    env: given.env ?? process.env,
    stdout: given.stdout ?? process.stdout,
    stderr: given.stderr ?? process.stderr,
    cwd: () => (given.cwd === undefined ? process.cwd() : given.cwd()),
    umask: (mask) => (given.umask === undefined ? process.umask(mask) : given.umask(mask)),
  }
}

/**
 * Writes a line that may hold a name from a file or a command line so that a terminal shows it and does nothing else with it.
 *
 * @param line - Text with no line feed that belongs to it.
 * @returns The line, each character that does not print written as its code point.
 */
function printable(line: string): string {
  return line.replace(UNPRINTABLE, (character) => `\\u{${(character.codePointAt(0) as number).toString(16)}}`)
}

/**
 * Tells whether a path is a directory.
 *
 * @param path - Where to look, absolute.
 * @returns `true` for a directory that can be reached.
 */
function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/**
 * Writes what stopped a command.
 *
 * @param host - The process.
 * @param head - What was refused.
 * @param problems - One line per problem.
 */
function complain(host: CommandHost, head: string, problems: readonly string[]): void {
  host.stderr.write([head, ...problems.map((problem) => `  - ${printable(problem)}`), ''].join('\n'))
}

/**
 * Runs an instance, its READMEs rendered by the linter's parser when an install holds one.
 *
 * @param command - The run.
 * @returns The runner's exit code, or 78 for a directory the operator named that does not exist or holds no linter that will do.
 */
async function serve(command: CommandRun): Promise<number> {
  const { options, settings, module, host, run } = command
  const named = options['linter']
  const directory = named === undefined ? null : resolve(host.cwd(), named)
  const refuse = (problem: string): number => {
    complain(host, 'forge serve cannot start:', [problem])
    return EXIT_CONFIG
  }
  // why: a package is looked for in every directory above too, so a misspelt name would find the linter of another install
  if (directory !== null && !isDirectory(directory)) return refuse('--linter must name a directory that exists.')
  const parser = findReadmeParser(directory ?? module)
  if (parser.kind === 'found') {
    handReadmeParser(parser.href)
    return run({ settings, readmeWorker: module })
  }
  const absent = parser.kind === 'absent'
  if (directory !== null) {
    return refuse(
      absent
        ? '--linter must name a directory whose install holds @hyperfrontend/linter.'
        : '--linter names an install whose @hyperfrontend/linter is too old to render READMEs: install a newer version.'
    )
  }
  host.stdout.write(
    absent
      ? 'READMEs are shown as text: no @hyperfrontend/linter is installed beside this command. Install it there, or name the directory of an install that holds it with --linter.\n'
      : 'READMEs are shown as text: the @hyperfrontend/linter installed beside this command is too old to render them. Install a newer version.\n'
  )
  return run({ settings })
}

/**
 * Prints a new token of the first owner the settings list, the token alone on standard output and whose it is on standard error.
 *
 * @param command - The run.
 * @returns 0, or 78 when the environment names no data directory.
 */
async function token(command: CommandRun): Promise<number> {
  const { options, settings, host } = command
  const dataDir = host.env['FORGE_DATA_DIR'] ?? ''
  if (!isAbsolute(dataDir)) {
    complain(host, 'forge token cannot run:', ['FORGE_DATA_DIR must be set to the data directory of the instance, an absolute path.'])
    return EXIT_CONFIG
  }
  // how: settings without an owner are refused by the call, which then writes nothing
  const owner = settings.owners[0] as ForgeOwner
  const issued = await issueOwnerToken({
    dataDir,
    settings,
    owner,
    scopes: (options['scopes'] as string).split(',') as OwnerTokenScope[],
    days: Number(options['days']),
    name: options['name'] as string,
  })
  host.stdout.write(`${issued}\n`)
  host.stderr.write(`${printable(`Issued to the owner ${owner.subject} at ${owner.issuer}.`)}\n`)
  return 0
}

/**
 * Restores a set from a directory of backups and prints the summary as JSON.
 *
 * @param command - The run.
 * @returns 0.
 */
async function restore(command: CommandRun): Promise<number> {
  const { options, settings, host } = command
  const summary = await restoreForge({
    store: directoryBackupStore(resolve(host.cwd(), options['from'] as string)),
    set: options['set'] ?? 'latest',
    target: resolve(host.cwd(), options['to'] as string),
    tenant: tenantOf(settings),
    git: [host.env['FORGE_GIT'] ?? 'git'],
    tokens: (options['tokens'] ?? 'keep') as RestoreOptions['tokens'],
  })
  host.stdout.write(`${stringify(summary, null, 2)}\n`)
  return 0
}

/**
 * Runs Forge's command line as the whole of a process: `serve`, `token` and `restore`, each on a settings file. It is what the
 * package's `forge` command calls, and what a consumer's own file calls to be that command under another name. The same module is the
 * README render worker: on that thread the call serves renders and reads no argument.
 *
 * @param options - The arguments, and the module that calls this.
 * @param deps - The process, and how an instance is run; the real ones when omitted.
 * @returns The exit code: 0 for a command that did what was asked; 64 for a command line that cannot be run; 78 for a settings file that cannot be used, a variable that is missing or malformed, or a `--linter` that cannot be used; 1 for everything found later, such as variables that do not go together, a secret the settings name and the environment lacks, or a data directory that does not exist. Only `serve` also ends the process.
 *
 * @example The command as a file of a consumer's own
 * ```typescript
 * import { forgeCommand } from '@hyperfrontend/forge/service'
 *
 * process.exitCode = await forgeCommand({ argv: process.argv.slice(2), module: new URL(import.meta.url) })
 * ```
 */
export async function forgeCommand(options: ForgeCommandOptions, deps: ForgeCommandDeps = {}): Promise<number> {
  if (isReadmeWorker()) {
    await serveHandedParser()
    return 0
  }
  const host = hostOf(deps.process ?? {})
  const line = parseForgeArgs(options.argv)
  if (line.kind === 'help') {
    host.stdout.write(FORGE_USAGE)
    return 0
  }
  if (line.kind === 'usage') {
    complain(host, 'forge cannot run this command line:', line.problems)
    host.stderr.write(`\n${FORGE_USAGE}`)
    return EXIT_USAGE
  }
  const read = readSettingsFile(resolve(host.cwd(), line.options['settings'] as string))
  if (read.problems !== null) {
    complain(host, 'The settings file cannot be used:', read.problems)
    return EXIT_CONFIG
  }
  // why: everything an instance writes is its own user's alone, and a directory a command writes is one an instance will run on
  host.umask(0o077)
  const command: CommandRun = {
    options: line.options,
    settings: read.settings,
    module: options.module,
    host,
    run: deps.run ?? runForge,
  }
  try {
    return await { serve, token, restore }[line.name](command)
  } catch (error) {
    host.stderr.write(`${printable(`forge ${line.name}: ${(error as Error).message}`)}\n`)
    return 1
  }
}
