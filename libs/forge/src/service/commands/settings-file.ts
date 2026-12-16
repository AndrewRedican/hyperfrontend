import type { ForgeSettings } from '../settings'
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, freeze, values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { settingsProblems } from '../settings-problems'
import { parsedUrl } from '../text'

/** Settings read from a file and found valid. */
export interface ReadSettings {
  /** The settings. */
  readonly settings: ForgeSettings
  /** No problem. */
  readonly problems: null
}

/** A settings file that cannot be used. */
export interface RefusedSettings {
  /** No settings. */
  readonly settings: null
  /** One line per problem, none with a value of the file in it. */
  readonly problems: readonly string[]
}

// note: Where the parser of JSON says it stopped, which it does for some mistakes and not for others.
const PLACE = /\((line \d+ column \d+)\)$/

// note: A member the settings do not name, inside one of the three lists whose entries stand beside a secret.
const BESIDE_SECRET = /^"(?:signIn|credentials|hookSecrets)\[\d+\]\..*" is not a setting\.$/s

// note: The most bytes of a settings file. The largest settings the bounds allow are far smaller.
const MOST_BYTES = 1048576

// note: The deepest a value of the file may sit. The settings' own deepest, a provider's scope, sits at the fifth level.
const MOST_DEPTH = 8

/**
 * Reads a regular file within the bound. What is read is what was opened and judged, and neither the open nor a read waits: a pipe nobody
 * writes to and a device that never ends are refused.
 *
 * @param file - The file's path.
 * @returns The file's text.
 */
function readRegular(file: string): string {
  // how: without O_NONBLOCK the open of a pipe waits for its writer; Windows has no such flag, and an absent one adds nothing here
  const descriptor = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK)
  try {
    if (!fstatSync(descriptor).isFile()) throw createError('It must be a regular file.')
    const held = Buffer.alloc(MOST_BYTES + 1)
    let length = 0
    for (let read = -1; read !== 0; length += read) read = readSync(descriptor, held, length, held.length - length, null)
    if (length > MOST_BYTES) throw createError('It must be at most 1 MiB.')
    return held.toString('utf8', 0, length)
  } finally {
    closeSync(descriptor)
  }
}

/**
 * Tells whether a JSON value nests deeper than a bound, looking no deeper than it.
 *
 * @param value - Any JSON value.
 * @param most - How many levels it may have.
 * @returns `true` when something sits below the last level allowed.
 */
function nestsDeeper(value: unknown, most: number): boolean {
  if (most === 0) return true
  return typeof value === 'object' && value !== null && values(value).some((entry) => nestsDeeper(entry, most - 1))
}

/**
 * Finds every text of a JSON value that is an address with a user name or a password in it.
 *
 * @param value - Any JSON value.
 * @param at - Where it sits in the settings, empty for the whole.
 * @returns One line per address, by its place alone.
 */
function credentialAddresses(value: unknown, at: string): string[] {
  if (isArray(value)) return value.flatMap((entry, index) => credentialAddresses(entry, `${at}[${index}]`))
  if (typeof value === 'object' && value !== null)
    return entries(value).flatMap(([name, entry]) => credentialAddresses(entry, at === '' ? name : `${at}.${name}`))
  const url = parsedUrl(value)
  return url !== null && (url.username !== '' || url.password !== '')
    ? [`"${at}" must not hold a user name or a password in its address.`]
    : []
}

/**
 * Reads an instance's settings from a JSON file, a regular file of at most 1 MiB, and holds them to `settingsProblems`, and to one rule
 * more: no text of the file is an address with a user name or a password in it. The problems are named together, each by its place and
 * never by its value. They are those that can be seen at once: what is inside a member of the wrong shape, or follows from one, is named
 * once the shape is right.
 *
 * @param file - The file's path.
 * @returns The settings, or the problems.
 *
 * @example A file with a misspelt member
 * ```typescript
 * readSettingsFile('/etc/forge/forge.json')
 * // => { settings: null, problems: ['"settings.namespace" is not a setting.', ...] }
 * ```
 */
export function readSettingsFile(file: string): ReadSettings | RefusedSettings {
  const refuse = (problems: readonly string[]): RefusedSettings => freeze({ settings: null, problems: freeze(problems) })
  let text: string
  try {
    text = readRegular(file)
  } catch (error) {
    const { code, message } = error as NodeJS.ErrnoException
    return refuse([code === undefined ? message : `It cannot be read: ${code}.`])
  }
  let settings: unknown
  try {
    // why: editors on Windows may put a byte order mark before the text, which JSON does not allow
    settings = parse(text.startsWith('\uFEFF') ? text.slice(1) : text)
  } catch (error) {
    // why: the parser's message quotes the text around the mistake, which may be a secret that belongs elsewhere
    const place = PLACE.exec((error as Error).message)
    return refuse([`It is not valid JSON${place === null ? '' : `, at ${place[1]}`}.`])
  }
  if (nestsDeeper(settings, MOST_DEPTH)) return refuse(['It nests deeper than any setting does.'])
  const shape = settingsProblems(settings)
  const problems = [
    ...shape,
    ...(shape.some((line) => BESIDE_SECRET.test(line))
      ? ['A secret is never written in the settings: "variable" names the environment variable that holds it.']
      : []),
    ...credentialAddresses(settings, ''),
  ]
  return problems.length > 0 ? refuse(problems) : freeze({ settings: settings as ForgeSettings, problems: null })
}
