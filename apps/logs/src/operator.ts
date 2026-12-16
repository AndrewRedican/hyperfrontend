import type { LineSource, StoredLine } from '@hyperfrontend/server/store'
import type { LogsSettings } from './settings'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { printable } from './printable'
import { MOST_QUERIED } from './routes/operator'

/** A call of the operator's command to the running service. */
export interface OperatorCall {
  /** The operator's key. */
  readonly headers: Readonly<Record<string, string>>
}

/** The transport of the operator's command. */
export type OperatorFetch = (url: string, call: OperatorCall) => Promise<Response>

/** What the operator's command works with. */
export interface OperatorDeps {
  /** The settings, for the operator's key variable and the names of the writers. */
  readonly settings: LogsSettings
  /** The process environment: the port and the operator's key. */
  readonly env: Readonly<Record<string, string | undefined>>
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** Calls the running service. */
  readonly fetch: OperatorFetch
  /** Writes one line for the operator. */
  readonly write: (line: string) => void
}

/** A command's arguments, read. */
interface Arguments {
  /** The query string each option becomes, by its parameter. */
  readonly query: Readonly<Record<string, string>>
  /** What is wrong with them, or `null`. */
  readonly mistake: string | null
}

/** An answer of the service, its body parsed. */
interface Answer {
  /** The status code. */
  readonly status: number
  /** The body. */
  readonly value: Readonly<Record<string, unknown>>
}

/** What one command runs with. */
interface Command {
  /** The query string of its options. */
  readonly query: Readonly<Record<string, string>>
  /** The names of the writers the settings list. */
  readonly writers: readonly string[]
  /** Calls the service. */
  readonly call: (path: string, query: Readonly<Record<string, string>>) => Promise<Answer>
  /** Writes a line. */
  readonly write: (line: string) => void
}

/** One of the operator's commands. */
interface CommandDefinition {
  /** The options it takes, `--` left out. */
  readonly options: readonly string[]
  /** Runs it and answers the exit code. */
  readonly run: (command: Command) => Promise<number>
}

// note: How the command is used, printed on a mistake.
const USAGE = freeze([
  'usage: operator <command>',
  '  query [--since 1h] [--until 10m] [--service name] [--contains text] [--limit 200]',
  '                                            the newest lines that match, oldest first',
  '  sources                                   what is held of each service',
  'A time is how long ago, a number and m, h or d.',
])

// note: A length: a number and a unit.
const LENGTH = /^([1-9][0-9]{0,5})([mhd])$/
const UNIT_MS: Readonly<Record<string, number>> = freeze({ m: 60000, h: 3600000, d: 86400000 })

// note: A limit as the operator writes it.
const LIMIT = /^[1-9][0-9]{0,3}$/

/**
 * Reads a time as the operator writes it: how long ago.
 *
 * @param text - `30m`, `12h` or `7d`.
 * @param now - The time, in milliseconds since the epoch.
 * @returns That long before now, as the query string writes it, or `null` when the text is no length.
 */
function ago(text: string, now: number): string | null {
  const length = LENGTH.exec(text)
  return length === null ? null : `${now - Number(length[1]) * (UNIT_MS[length[2] as string] as number)}`
}

/**
 * Reads one option's value into the query string's.
 *
 * @param name - The option, `--` left out.
 * @param text - Its value as written.
 * @param now - The time, in milliseconds since the epoch.
 * @returns The value the service is asked with, or `null` for one that does not read.
 */
function readValue(name: string, text: string, now: number): string | null {
  if (name === 'since' || name === 'until') return ago(text, now)
  if (name === 'limit') return LIMIT.test(text) && Number(text) <= MOST_QUERIED ? text : null
  return text === '' ? null : text
}

/**
 * Reads a command's arguments: options with a value each, and nothing else.
 *
 * @param argv - The arguments after the command's name.
 * @param known - The options the command takes.
 * @param now - The time, in milliseconds since the epoch.
 * @returns The query string, or the first mistake.
 */
function readArguments(argv: readonly string[], known: readonly string[], now: number): Arguments {
  const query: Record<string, string> = {}
  for (let index = 0; index < argv.length; index += 2) {
    const word = argv[index] as string
    const name = word.startsWith('--') ? word.slice(2) : ''
    if (!known.includes(name)) return { query, mistake: `"${word}" is no option of this command` }
    const text = argv[index + 1] ?? ''
    const value = readValue(name, text, now)
    if (value === null) return { query, mistake: `"${text}" is no value of ${word}` }
    query[name] = value
  }
  return { query, mistake: null }
}

/**
 * Writes a time for the operator.
 *
 * @param at - Milliseconds since the epoch.
 * @returns The UTC time to the millisecond, `2026-12-15T03:24:19.123Z`.
 */
function time(at: number): string {
  return createDate(at).toISOString()
}

/**
 * Writes the service's refusal.
 *
 * @param command - The command that was refused.
 * @param answer - The refusal.
 * @returns The exit code 1.
 */
function refused(command: Command, answer: Answer): number {
  command.write(`the log service answered ${answer.status}: ${stringify(answer.value)}`)
  return 1
}

// note: What each command does, by name.
const COMMANDS: Readonly<Record<string, CommandDefinition>> = freeze({
  query: {
    options: ['since', 'until', 'service', 'contains', 'limit'],
    run: async (command: Command) => {
      const found = await command.call('/v1/lines', command.query)
      if (found.status !== 200) return refused(command, found)
      const lines = found.value['lines'] as StoredLine[]
      lines.forEach((line) => command.write(`${time(line.at)} ${line.source} ${line.line}`))
      command.write(`${lines.length} shown`)
      return 0
    },
  },
  sources: {
    options: [],
    run: async (command: Command) => {
      const listed = await command.call('/v1/sources', {})
      if (listed.status !== 200) return refused(command, listed)
      const held = listed.value['sources'] as LineSource[]
      held.forEach((source) => command.write(`${source.source}: ${source.lines} lines, ${time(source.oldest)} to ${time(source.newest)}`))
      // why: a writer whose key is not set, or whose service is not connected yet, is what the operator looks for here, and the store knows nothing of it
      command.writers
        .filter((name) => !held.some((source) => source.source === name))
        .forEach((name) => command.write(`${name}: nothing held`))
      return 0
    },
  },
})

/**
 * Runs one command of the operator against the log service running beside it, on the port its environment names, with the operator's key.
 * Everything it writes passes through `printable`, so no stored line acts on the terminal it is read in.
 *
 * @param argv - The arguments after `operator`.
 * @param deps - The settings, the environment, the clock, the transport and the output.
 * @returns The exit code: 0 when the command did what it says, 1 when the service refused or could not be reached, 64 for a mistake in the command.
 *
 * @example Reading the last hour's server errors of one service
 * ```typescript
 * await runOperator(['query', '--since', '1h', '--service', 'run-state', '--contains', 'status=5'], { settings, env: process.env, now: dateNow, fetch, write })
 * // prints each line with its time and its service, then how many were shown, and returns 0
 * ```
 */
export async function runOperator(argv: readonly string[], deps: OperatorDeps): Promise<number> {
  const [name = '', ...rest] = argv
  const write = (line: string): void => deps.write(printable(line))
  const mistake = (line: string): number => {
    write(line)
    USAGE.forEach(write)
    return 64
  }
  const variable = deps.settings.callers.find((caller) => caller.role === 'operator')?.variable
  const key = variable === undefined ? undefined : deps.env[variable]
  if (key === undefined || key === '') {
    return mistake(variable === undefined ? 'the settings name no operator' : `the operator's key is not in ${variable}`)
  }
  const definition = keys(COMMANDS).includes(name) ? COMMANDS[name] : undefined
  if (definition === undefined) {
    return mistake(name === '' ? 'no command was given' : `"${name}" is no command`)
  }
  const read = readArguments(rest, definition.options, deps.now())
  if (read.mistake !== null) {
    return mistake(read.mistake)
  }
  const call = async (path: string, query: Readonly<Record<string, string>>): Promise<Answer> => {
    const url = createURL(path, `http://127.0.0.1:${deps.env['PORT'] ?? '8080'}`)
    entries(query).forEach(([parameter, value]) => url.searchParams.set(parameter, value))
    const answer = await deps.fetch(url.href, { headers: { 'X-Api-Key': key } })
    const text = await answer.text()
    // why: the kernel refuses a caller it does not know in plain text, and the operator reads that refusal as well as any other
    const json = (answer.headers.get('content-type') ?? '').startsWith('application/json')
    return { status: answer.status, value: json ? (parse(text) as Record<string, unknown>) : { message: text } }
  }
  const writers = deps.settings.callers.filter((caller) => caller.role === 'writer').map((caller) => caller.name)
  try {
    return await definition.run({ query: read.query, writers, call, write })
  } catch (error) {
    write(`the log service could not be reached: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
