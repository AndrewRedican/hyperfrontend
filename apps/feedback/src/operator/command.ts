import type { Summary } from '../report/summary'
import type { SurfaceTally } from '../report/tally'
import type { FeedbackSettings } from '../settings'
import type { ShownReport } from './format'
import { dateUTC } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { formatListed, formatReport, formatSummary, formatSurfaces, minute } from './format'
import { printable, printableJson } from './printable'

/** A call of the operator's command to the running service. */
export interface OperatorCall {
  /** The method; GET when omitted. */
  readonly method?: string
  /** The operator's key, and the type of a body. */
  readonly headers: Readonly<Record<string, string>>
  /** The body, JSON text. */
  readonly body?: string
}

/** The transport of the operator's command. */
export type OperatorFetch = (url: string, call: OperatorCall) => Promise<Response>

/** What the operator's command works with. */
export interface OperatorDeps {
  /** The settings, for the operator's key variable. */
  readonly settings: FeedbackSettings
  /** The process environment: the port and the operator's key. */
  readonly env: Readonly<Record<string, string | undefined>>
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
  /** Calls the running service. */
  readonly fetch: OperatorFetch
  /** Writes one line for the operator. */
  readonly write: (line: string) => void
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
  /** The reference it names, or the empty text for a command that takes none. */
  readonly reference: string
  /** Calls the service. */
  readonly call: (path: string, query: Readonly<Record<string, string>>, method?: string, body?: unknown) => Promise<Answer>
  /** Writes a line, escaped. */
  readonly write: (line: string) => void
}

/** A command's arguments, read. */
interface ReadArguments {
  /** The reference it names, or the empty text. */
  readonly reference: string
  /** The query string of its options, defaults included. */
  readonly query: Record<string, string>
}

/** One of the operator's commands. */
interface CommandDefinition {
  /** The options it takes, `--` left out. */
  readonly options: readonly string[]
  /** Whether it takes a reference before its options. */
  readonly reference: boolean
  /** The options it is run with when they are not given. */
  readonly defaults: Readonly<Record<string, string>>
  /** Runs it and answers the exit code. */
  readonly run: (command: Command) => Promise<number>
}

// note: How the command is used, printed on a mistake.
const USAGE = freeze([
  'usage: operator <command>',
  '  summary  [--since 7d] [--until 0d] [--surface /docs] [--least 3]   ratings, reports and the lowest-rated pages',
  '  surfaces [--since 30d] [--until 0d] [--surface /docs] [--order lowest|highest|most] [--least 1] [--limit 20]',
  '                                            each page rated, ranked',
  '  reports  [--since 30d] [--until 0d] [--surface /docs] [--status new|reviewed|dismissed] [--kind problem|suggestion] [--limit 20]',
  '                                            the newest reports that match',
  '  show <reference>                          one report whole, its contact address included',
  '  review <reference> --status reviewed|dismissed|new',
  '  delete <reference>                        removes a report, as a visitor who lost the code may ask',
  '  export [--kind ratings|reports] [--since 30d] [--until 0d]',
  '                                            every record of the window, one JSON object a line',
  'A time is how long ago, a number and m, h or d, or a day in UTC, 2026-12-31.',
])

// note: A length: a number and a unit; and a day.
const LENGTH = /^([0-9]{1,6})([mhd])$/
const DAY = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/
const UNIT_MS: Readonly<Record<string, number>> = freeze({ m: 60000, h: 3600000, d: 86400000 })

// note: The options whose value is a time, and those whose value is a number.
const TIMES = ['since', 'until']
const NUMBERS = /^[1-9][0-9]{0,5}$/

/**
 * Reads a time as the operator writes it: how long ago, or a day.
 *
 * @param text - `30m`, `12h`, `7d` or `2026-12-31`.
 * @param now - The time, in milliseconds since the epoch.
 * @returns The time as the query string writes it, or `null` when the text is neither.
 */
function readTime(text: string, now: number): string | null {
  const length = LENGTH.exec(text)
  if (length !== null) return `${now - Number(length[1]) * (UNIT_MS[length[2] as string] as number)}`
  const day = DAY.exec(text)
  if (day === null) return null
  const at = dateUTC(Number(day[1]), Number(day[2]) - 1, Number(day[3]))
  // why: a day that does not exist, such as the 31st of a short month, would roll into the next month, so the day is held to its own text
  return minute(at).startsWith(text) ? `${at}` : null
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
  if (TIMES.includes(name)) return readTime(text, now)
  if (name === 'least' || name === 'limit') return NUMBERS.test(text) ? text : null
  return text === '' ? null : text
}

/**
 * Reads a command's arguments: its reference where it takes one, then options with a value each, and nothing else.
 *
 * @param argv - The arguments after the command's name.
 * @param definition - The command, for its options, its reference and its defaults.
 * @param now - The time, in milliseconds since the epoch.
 * @returns The reference and the query string, or the first mistake.
 */
function readArguments(argv: readonly string[], definition: CommandDefinition, now: number): ReadArguments | string {
  const reference = definition.reference ? (argv[0] ?? '') : ''
  if (definition.reference && (reference === '' || reference.startsWith('--'))) return 'the command needs a reference'
  const query: Record<string, string> = {}
  for (let index = definition.reference ? 1 : 0; index < argv.length; index += 2) {
    const word = argv[index] as string
    const name = word.startsWith('--') ? word.slice(2) : ''
    if (!definition.options.includes(name)) return `"${word}" is no option of this command`
    const text = argv[index + 1] ?? ''
    const value = readValue(name, text, now)
    if (value === null) return `"${text}" is no value of ${word}`
    query[name] = value
  }
  for (const [name, text] of entries(definition.defaults)) query[name] ??= readValue(name, text, now) as string
  return { reference, query }
}

/**
 * Writes the service's refusal.
 *
 * @param command - The command that was refused.
 * @param answer - The refusal.
 * @returns The exit code 1.
 */
function refused(command: Command, answer: Answer): number {
  command.write(`the feedback service answered ${answer.status}: ${stringify(answer.value)}`)
  return 1
}

/**
 * Writes the path of a report, from the reference the operator gave.
 *
 * @param command - The command whose reference names the report.
 * @returns The path, its reference encoded.
 */
const reportPath = (command: Command): string => `/v1/operator/reports/${encodeURIComponent(command.reference)}`

// note: What each command does, by name.
const COMMANDS: Readonly<Record<string, CommandDefinition>> = freeze({
  summary: {
    options: ['since', 'until', 'surface', 'least'],
    reference: false,
    defaults: { since: '7d' },
    run: async (command: Command) => {
      const found = await command.call('/v1/operator/summary', command.query)
      if (found.status !== 200) return refused(command, found)
      formatSummary(found.value as unknown as Summary).forEach(command.write)
      return 0
    },
  },
  surfaces: {
    options: ['since', 'until', 'surface', 'order', 'least', 'limit'],
    reference: false,
    defaults: { since: '30d' },
    run: async (command: Command) => {
      const found = await command.call('/v1/operator/surfaces', command.query)
      if (found.status !== 200) return refused(command, found)
      formatSurfaces(found.value['surfaces'] as SurfaceTally[], found.value['ranked'] as number).forEach(command.write)
      return 0
    },
  },
  reports: {
    options: ['since', 'until', 'surface', 'status', 'kind', 'limit'],
    reference: false,
    defaults: { since: '30d' },
    run: async (command: Command) => {
      const found = await command.call('/v1/operator/reports', command.query)
      if (found.status !== 200) return refused(command, found)
      const reports = found.value['reports'] as ShownReport[]
      reports.forEach((report) => formatListed(report).forEach(command.write))
      command.write(`${reports.length} of ${found.value['count'] as number} shown, newest first`)
      return 0
    },
  },
  show: {
    options: [],
    reference: true,
    defaults: {},
    run: async (command: Command) => {
      const found = await command.call(reportPath(command), {})
      if (found.status !== 200) return refused(command, found)
      formatReport(found.value['report'] as ShownReport).forEach(command.write)
      return 0
    },
  },
  review: {
    options: ['status'],
    reference: true,
    defaults: {},
    run: async (command: Command) => {
      const status = command.query['status']
      if (status === undefined) {
        command.write('review needs --status')
        return 64
      }
      const found = await command.call(`${reportPath(command)}/status`, {}, 'PUT', { schema: 1, status })
      if (found.status !== 200) return refused(command, found)
      command.write(`${command.reference} is ${status}`)
      return 0
    },
  },
  delete: {
    options: [],
    reference: true,
    defaults: {},
    run: async (command: Command) => {
      const found = await command.call(reportPath(command), {}, 'DELETE')
      if (found.status !== 204) return refused(command, found)
      command.write(`${command.reference} is deleted; the daily copies taken before it hold it until they are removed in turn`)
      return 0
    },
  },
  export: {
    options: ['kind', 'since', 'until'],
    reference: false,
    defaults: { kind: 'ratings' },
    run: async (command: Command) => {
      let after: string | undefined
      do {
        const found = await command.call('/v1/operator/export', { ...command.query, ...(after === undefined ? {} : { after }) })
        if (found.status !== 200) return refused(command, found)
        ;(found.value['records'] as unknown[]).forEach((record) => command.write(stringify(record)))
        after = found.value['after'] as string | undefined
      } while (after !== undefined)
      return 0
    },
  },
})

/**
 * Runs one command of the operator against the feedback service running beside it, on the port its environment names, with the operator's
 * key. Everything it writes is escaped, so no text a visitor sent acts on the terminal it is read in: a line through `printable`, and an
 * exported record through `printableJson`, which keeps it JSON.
 *
 * @param argv - The arguments after `operator`.
 * @param deps - The settings, the environment, the clock, the transport and the output.
 * @returns The exit code: 0 when the command did what it says, 1 when the service refused or could not be reached, 64 for a mistake in the command.
 *
 * @example The last week, as the reporting style shows it
 * ```typescript
 * await runOperator(['summary', '--since', '7d'], { settings, env: process.env, now: dateNow, fetch, write })
 * // prints the website's satisfaction, the pages' usefulness, the reports and the lowest-rated pages, and returns 0
 * ```
 */
export async function runOperator(argv: readonly string[], deps: OperatorDeps): Promise<number> {
  const [name = '', ...rest] = argv
  const exporting = name === 'export'
  const write = (line: string): void => deps.write(exporting && line.startsWith('{') ? printableJson(line) : printable(line))
  const mistake = (line: string): number => {
    write(line)
    USAGE.forEach(write)
    return 64
  }
  const variable = deps.settings.operatorVariable
  const key = deps.env[variable]
  if (key === undefined || key === '') return mistake(`the operator's key is not in ${variable}`)
  const definition = keys(COMMANDS).includes(name) ? COMMANDS[name] : undefined
  if (definition === undefined) return mistake(name === '' ? 'no command was given' : `"${name}" is no command`)
  const read = readArguments(rest, definition, deps.now())
  if (typeof read === 'string') return mistake(read)
  const call = async (path: string, query: Readonly<Record<string, string>>, method = 'GET', body?: unknown): Promise<Answer> => {
    const url = createURL(path, `http://127.0.0.1:${deps.env['PORT'] ?? '8080'}`)
    entries(query).forEach(([parameter, value]) => url.searchParams.set(parameter, value))
    const answer = await deps.fetch(url.href, {
      method,
      headers: { 'X-Api-Key': key, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: stringify(body) }),
    })
    const text = await answer.text()
    // why: the kernel refuses in plain text, and the operator reads that refusal as well as any other
    const json = (answer.headers.get('content-type') ?? '').startsWith('application/json')
    return { status: answer.status, value: json ? (parse(text) as Record<string, unknown>) : { message: text } }
  }
  try {
    return await definition.run({ query: read.query, reference: read.reference, call, write })
  } catch (error) {
    write(`the feedback service could not be reached: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
