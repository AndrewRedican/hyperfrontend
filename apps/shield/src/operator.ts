import type { Exclusion, ExclusionReason, ReasonCatalog } from '@hyperfrontend/server/shield'
import type { AuditRecord } from '@hyperfrontend/server/store'
import type { ShieldSettings } from './settings'
import type { Allowance } from './state/ledger'
import { createDate } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { describeExclusion, parseRange, subjectRange } from '@hyperfrontend/server/shield'

/** A call of the operator's command to the running service. */
export interface OperatorCall {
  /** The method. */
  readonly method: string
  /** The operator's key, and the content type of a body. */
  readonly headers: Readonly<Record<string, string>>
  /** The order, as JSON, for a write. */
  readonly body?: string
}

/** The transport of the operator's command. */
export type OperatorFetch = (url: string, call: OperatorCall) => Promise<Response>

/** What the operator's command works with. */
export interface OperatorDeps {
  /** The settings, for the operator's key variable. */
  readonly settings: ShieldSettings
  /** The process environment: the port and the operator's key. */
  readonly env: Readonly<Record<string, string | undefined>>
  /** Calls the running service. */
  readonly fetch: OperatorFetch
  /** Writes one line for the operator. */
  readonly write: (line: string) => void
}

/** A command's arguments, split into words and options. */
interface Arguments {
  /** The words, in order. */
  readonly words: readonly string[]
  /** `--for`, `--note`, `--after`, by name. */
  readonly options: Readonly<Record<string, string>>
  /** Whether `--indefinite` was given. */
  readonly indefinite: boolean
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
  /** The range the command names, as its path writes it, or empty for a command that names none. */
  readonly range: string
  /** The codes after the range. */
  readonly codes: readonly string[]
  /** The options. */
  readonly options: Readonly<Record<string, string>>
  /** The length of an exclusion, `null` for indefinitely, `undefined` for the policy's. */
  readonly forMs: number | null | undefined
  /** Calls the service. */
  readonly call: (method: string, path: string, body?: unknown) => Promise<Answer>
  /** Writes a line. */
  readonly write: (line: string) => void
}

// note: How the command is used, printed on a mistake.
const USAGE = [
  'usage: operator <command>',
  '  list                                      the exclusions in force, explained',
  '  show <range>                              one range: its exclusion, its allowance, its history',
  '  exclude <range> <code>... [--for 7d | --indefinite] [--note text]',
  '  lift <range> <lift.code> [--note text]',
  '  allow <range> <allow.code>... [--note text]',
  '  disallow <range> <lift.code> [--note text]',
  '  allowances                                every allowance',
  '  decisions [--after cursor]                the record of decisions, newest first',
  '  reasons                                   every reason code',
  'A range is an address (an IPv6 address stands for its /64) or a network with its prefix.',
]

// note: A length: a number and a unit.
const LENGTH = /^([1-9][0-9]{0,5})([mhd])$/
const UNIT_MS: Readonly<Record<string, number>> = freeze({ m: 60000, h: 3600000, d: 86400000 })

// note: The commands that name a range.
const RANGED = freeze(['show', 'exclude', 'lift', 'allow', 'disallow'])

/**
 * Splits a command's arguments.
 *
 * @param argv - The arguments after `operator`.
 * @returns The words and the options.
 */
function split(argv: readonly string[]): Arguments {
  const words: string[] = []
  const options: Record<string, string> = {}
  let indefinite = false
  for (let index = 0; index < argv.length; index += 1) {
    const word = argv[index] as string
    if (word === '--indefinite') {
      indefinite = true
    } else if (word.startsWith('--')) {
      options[word.slice(2)] = argv[index + 1] ?? ''
      index += 1
    } else {
      words.push(word)
    }
  }
  return { words, options, indefinite }
}

/**
 * Writes a time for the operator.
 *
 * @param at - Milliseconds since the epoch.
 * @returns The UTC minute, `2026-12-09 03:53 UTC`.
 */
function minute(at: number): string {
  return `${createDate(at).toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/**
 * Builds a catalog of the reasons the service answered.
 *
 * @param reasons - The reasons as `GET /v1/reasons` lists them.
 * @returns A catalog that finds each reason by its code.
 */
function catalogOf(reasons: readonly ExclusionReason[]): ReasonCatalog {
  return freeze({ reasons, find: (code: string) => reasons.find((reason) => reason.code === code) })
}

/**
 * Writes the service's refusal.
 *
 * @param command - The command that was refused.
 * @param answer - The refusal.
 * @returns The exit code 1.
 */
function refused(command: Command, answer: Answer): number {
  command.write(`the shield answered ${answer.status}: ${stringify(answer.value)}`)
  return 1
}

/**
 * Reads the service's reasons into a catalog.
 *
 * @param command - The command, for its call.
 * @returns A catalog that finds each reason by its code, or the refusal.
 */
async function catalog(command: Command): Promise<ReasonCatalog | Answer> {
  const answer = await command.call('GET', '/v1/reasons')
  return answer.status === 200 ? catalogOf(answer.value['reasons'] as ExclusionReason[]) : answer
}

/**
 * Tells a catalog from a refusal.
 *
 * @param read - What `catalog` resolved with.
 * @returns `true` for a refusal.
 */
function isAnswer(read: ReasonCatalog | Answer): read is Answer {
  return 'status' in read
}

/**
 * Writes the causes of an allowance.
 *
 * @param allowance - An allowance as the service lists it.
 * @returns Its codes with their notes.
 */
function allowanceText(allowance: Allowance): string {
  return allowance.reasons.map((cause) => `${cause.code}${cause.note === null ? '' : ` (${cause.note})`}`).join(', ')
}

// note: What each command does, by name.
const COMMANDS: Readonly<Record<string, (command: Command) => Promise<number>>> = freeze({
  list: async (command: Command) => {
    const listed = await command.call('GET', '/v1/exclusions')
    if (listed.status !== 200) return refused(command, listed)
    const reasons = await catalog(command)
    if (isAnswer(reasons)) return refused(command, reasons)
    const exclusions = listed.value['exclusions'] as Exclusion[]
    exclusions.forEach((exclusion) => command.write(describeExclusion(exclusion, reasons)))
    command.write(`${exclusions.length} exclusions in force`)
    return 0
  },
  reasons: async (command: Command) => {
    const read = await catalog(command)
    if (isAnswer(read)) return refused(command, read)
    read.reasons.forEach((reason) =>
      command.write(
        `${reason.code} (${reason.kind}${reason.certainty === null ? '' : `, ${reason.certainty}`}): ${reason.title}. ${reason.description}`
      )
    )
    return 0
  },
  allowances: async (command: Command) => {
    const listed = await command.call('GET', '/v1/allowances')
    if (listed.status !== 200) return refused(command, listed)
    ;(listed.value['allowances'] as Allowance[]).forEach((allowance) =>
      command.write(`${allowance.range} allowed since ${minute(allowance.since)}: ${allowanceText(allowance)}`)
    )
    return 0
  },
  decisions: async (command: Command) => {
    const after = command.options['after']
    const listed = await command.call('GET', `/v1/decisions${after === undefined ? '' : `?after=${encodeURIComponent(after)}`}`)
    if (listed.status !== 200) return refused(command, listed)
    ;(listed.value['decisions'] as AuditRecord[]).forEach((decision) =>
      command.write(
        `${minute(decision.createdAt)} ${decision.action} ${decision.target ?? '-'} by ${decision.actor?.subject ?? 'the shield'}: ${stringify(decision.detail)}`
      )
    )
    if (typeof listed.value['after'] === 'string') command.write(`more: decisions --after ${listed.value['after']}`)
    return 0
  },
  show: async (command: Command) => {
    const shown = await command.call('GET', `/v1/exclusions/${command.range}`)
    if (shown.status !== 200) return refused(command, shown)
    command.write((shown.value['explanation'] as string | null) ?? `${command.range} is not excluded`)
    const allowance = shown.value['allowance'] as Allowance | null
    if (allowance !== null) command.write(`${command.range} is allowed: ${allowanceText(allowance)}`)
    ;(shown.value['history'] as AuditRecord[]).forEach((record) =>
      command.write(`  ${minute(record.createdAt)} ${record.action} ${stringify(record.detail)}`)
    )
    return 0
  },
  exclude: async (command: Command) => {
    const body = {
      codes: command.codes,
      note: command.options['note'] ?? null,
      ...(command.forMs === undefined ? {} : { forMs: command.forMs }),
    }
    const done = await command.call('PUT', `/v1/exclusions/${command.range}`, body)
    if (done.status !== 200) return refused(command, done)
    command.write(done.value['explanation'] as string)
    return 0
  },
  allow: async (command: Command) => {
    const done = await command.call('PUT', `/v1/allowances/${command.range}`, {
      codes: command.codes,
      note: command.options['note'] ?? null,
    })
    if (done.status !== 200) return refused(command, done)
    command.write(`${command.range} is allowed: ${command.codes.join(', ')}`)
    return 0
  },
  lift: async (command: Command) => {
    const done = await command.call('DELETE', `/v1/exclusions/${command.range}`, {
      codes: command.codes,
      note: command.options['note'] ?? null,
    })
    if (done.status !== 200) return refused(command, done)
    command.write(`${command.range} is no longer excluded`)
    return 0
  },
  disallow: async (command: Command) => {
    const done = await command.call('DELETE', `/v1/allowances/${command.range}`, {
      codes: command.codes,
      note: command.options['note'] ?? null,
    })
    if (done.status !== 200) return refused(command, done)
    command.write(`${command.range} is no longer allowed`)
    return 0
  },
})

/**
 * Reads a length as the operator writes it.
 *
 * @param text - `30m`, `12h` or `7d`.
 * @returns Its milliseconds, or `null` when it is no length.
 */
function lengthMs(text: string): number | null {
  const length = LENGTH.exec(text)
  return length === null ? null : Number(length[1]) * (UNIT_MS[length[2] as string] as number)
}

/**
 * Runs one command of the operator against the shield running beside it, on the port its environment names, with the operator's key.
 *
 * @param argv - The arguments after `operator`.
 * @param deps - The settings, the environment, the transport and the output.
 * @returns The exit code: 0 when the command did what it says, 1 when the shield refused or could not be reached, 64 for a mistake in the command.
 *
 * @example Excluding an address by hand
 * ```typescript
 * await runOperator(['exclude', '203.0.113.7', 'manual.abuse', '--note', 'scraping the history'], { settings, env: process.env, fetch, write })
 * // prints the exclusion's explanation and returns 0
 * ```
 */
export async function runOperator(argv: readonly string[], deps: OperatorDeps): Promise<number> {
  const { words, options, indefinite } = split(argv)
  const [name = '', target = '', ...codes] = words
  const mistake = (line: string): number => {
    deps.write(line)
    USAGE.forEach((usage) => deps.write(usage))
    return 64
  }
  const variable = deps.settings.callers.find((caller) => caller.role === 'operator')?.variable
  const key = variable === undefined ? undefined : deps.env[variable]
  if (key === undefined || key === '') {
    return mistake(variable === undefined ? 'the settings name no operator' : `the operator's key is not in ${variable}`)
  }
  const run = COMMANDS[name]
  if (run === undefined) {
    return mistake(name === '' ? 'no command was given' : `"${name}" is no command`)
  }
  const range = RANGED.includes(name) ? ((target.includes('/') ? parseRange(target) : subjectRange(target))?.text ?? null) : ''
  if (range === null) {
    return mistake(`"${target}" is no range`)
  }
  const forMs = indefinite ? null : options['for'] === undefined ? undefined : lengthMs(options['for'])
  if (forMs === null && !indefinite) {
    return mistake(`"${options['for']}" is no length: write a number and m, h or d`)
  }
  const origin = `http://127.0.0.1:${deps.env['PORT'] ?? '8080'}`
  const call = async (method: string, path: string, body?: unknown): Promise<Answer> => {
    const answer = await deps.fetch(`${origin}${path}`, {
      method,
      headers: { 'X-Api-Key': key, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: stringify(body) }),
    })
    const text = await answer.text()
    // why: the kernel refuses a caller it does not know in plain text, and the operator reads that refusal as well as any other
    const json = (answer.headers.get('content-type') ?? '').startsWith('application/json')
    return { status: answer.status, value: json ? (parse(text) as Record<string, unknown>) : { message: text } }
  }
  try {
    return await run({ range, codes, options, forMs, call, write: deps.write })
  } catch (error) {
    deps.write(`the shield could not be reached: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}
