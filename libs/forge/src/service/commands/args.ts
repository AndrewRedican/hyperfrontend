import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { SET_ID } from '../backup/set'
import { isPlainLabel } from '../text'

/** A command of Forge's command line. */
export type ForgeCommandName = 'serve' | 'token' | 'restore'

/** A command line that names a command and every option it needs. */
export interface ForgeCommandLine {
  /** What was asked for. */
  readonly kind: 'run'
  /** The command. */
  readonly name: ForgeCommandName
  /** The value of each option given, by the option's name without its dashes. */
  readonly options: Readonly<Record<string, string>>
}

/** A command line that asks for the usage. */
export interface ForgeHelpLine {
  /** What was asked for. */
  readonly kind: 'help'
}

/** A command line that cannot be run. */
export interface ForgeUsageError {
  /** What was asked for. */
  readonly kind: 'usage'
  /** One line per problem, none with a value of the command line in it. */
  readonly problems: readonly string[]
}

/** The options of a command. */
interface CommandOptions {
  /** The options it cannot run without. */
  readonly required: readonly string[]
  /** The options it can run without. */
  readonly optional: readonly string[]
}

// note: The options of each command, every one of which takes a value.
const COMMANDS: ReadonlyMap<string, CommandOptions> = /*#__PURE__*/ createMap<string, CommandOptions>([
  ['serve', { required: ['settings'], optional: ['linter'] }],
  ['token', { required: ['settings', 'scopes', 'days', 'name'], optional: [] }],
  ['restore', { required: ['settings', 'from', 'to'], optional: ['set', 'tokens'] }],
])

// note: The scopes a token may carry.
const SCOPES: readonly string[] = /*#__PURE__*/ freeze(['git:read', 'git:write', 'admin'])

/** What the value of an option must be. */
interface ValueRule {
  /** Tells whether a value will do. */
  readonly accepts: (value: string) => boolean
  /** The rule, as the end of a sentence that starts with the option. */
  readonly must: string
}

// note: The options whose values the command line alone can judge; a path is judged by what is there, and a count of days also by the settings.
const RULES: ReadonlyMap<string, ValueRule> = /*#__PURE__*/ createMap<string, ValueRule>([
  [
    'scopes',
    {
      accepts: (value) => {
        const given = value.split(',')
        return given.every((scope) => SCOPES.includes(scope)) && createSet(given).size === given.length
      },
      must: 'must be one or more of git:read, git:write and admin, each once, with commas between them.',
    },
  ],
  ['days', { accepts: (value) => /^[0-9]+$/.test(value), must: 'must be a whole number, in digits alone.' }],
  ['name', { accepts: isPlainLabel, must: 'must be 1 to 64 characters with no control character.' }],
  ['set', { accepts: (value) => value === 'latest' || SET_ID.test(value), must: 'must be the 17 digits of a set, or latest.' }],
  ['tokens', { accepts: (value) => value === 'keep' || value === 'drop', must: 'must be keep or drop.' }],
])

/** The usage, as `--help` prints it and as a command line that cannot be run is answered. */
export const FORGE_USAGE = `usage: forge serve   --settings <file> [--linter <directory>]
       forge token   --settings <file> --scopes <scope,...> --days <number> --name <text>
       forge restore --settings <file> --from <directory> --to <directory> [--set <id>] [--tokens keep|drop]

  serve    runs an instance until it is told to stop
  token    prints a new token of the first owner the settings list, for the instance in FORGE_DATA_DIR
  restore  writes a backup set into a new data directory

  --settings  the instance's settings, a JSON file; secrets stay in the environment, under the names it gives
  --linter    a directory whose install holds @hyperfrontend/linter, which renders READMEs; the command's own when omitted
  --scopes    one or more of git:read, git:write and admin
  --days      how many days the token lives
  --name      the token's name in the owner's list
  --from      a directory of backups, laid out as Forge wrote them
  --to        the data directory to create: absent, or an empty directory
  --set       the id of a set; the newest complete one when omitted
  --tokens    drop to delete every access token of the set, one revoked since the backup among them; kept when omitted
`

/**
 * Reads a command line. Every option takes a value, as `--name value` or `--name=value`; the second form is the one for a value that
 * starts with two dashes. Nothing of a value is repeated in a problem.
 *
 * @param argv - The arguments after the command's own name.
 * @returns The command and its options, a request for the usage, or every problem.
 *
 * @example Two problems in one answer
 * ```typescript
 * parseForgeArgs(['serve', '--setting', 'forge.json'])
 * // => { kind: 'usage', problems: ['--setting is not an option of serve.', '--settings is missing.'] }
 * ```
 */
export function parseForgeArgs(argv: readonly string[]): ForgeCommandLine | ForgeHelpLine | ForgeUsageError {
  const [name, ...rest] = argv
  if (name === 'help' || argv.includes('--help')) return freeze({ kind: 'help' })
  const command = COMMANDS.get(name ?? '')
  if (command === undefined) return freeze({ kind: 'usage', problems: ['The first argument must be serve, token or restore.'] })
  const known = [...command.required, ...command.optional]
  const given = createMap<string, string>()
  const problems: string[] = []
  for (let index = 0; index < rest.length; index++) {
    const argument = rest[index] as string
    if (!argument.startsWith('--')) {
      // why: a stray argument may be a secret pasted in the wrong place, so it is named by where it stands
      problems.push(`Argument ${index + 2} belongs to no option.`)
      continue
    }
    const equals = argument.indexOf('=')
    const option = argument.slice(2, equals === -1 ? undefined : equals)
    const next = rest[index + 1]
    const follows = equals === -1 && next !== undefined && !next.startsWith('--')
    const value = follows ? next : equals === -1 ? '' : argument.slice(equals + 1)
    if (follows) index++
    if (!known.includes(option)) problems.push(`--${option} is not an option of ${name}.`)
    else if (given.has(option)) problems.push(`--${option} is given twice.`)
    else {
      given.set(option, value)
      const rule = RULES.get(option)
      if (value === '') problems.push(`--${option} needs a value.`)
      else if (rule !== undefined && !rule.accepts(value)) problems.push(`--${option} ${rule.must}`)
    }
  }
  problems.push(...command.required.filter((option) => !given.has(option)).map((option) => `--${option} is missing.`))
  return problems.length > 0
    ? freeze({ kind: 'usage', problems: freeze(problems) })
    : freeze({ kind: 'run', name: name as ForgeCommandName, options: freeze(fromEntries([...given])) })
}
