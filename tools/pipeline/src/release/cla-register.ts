/**
 * The register of the accounts that signed the Contributor License Agreement: a JSON file the
 * repository keeps, read as the branch a change is proposed to holds it and never from the change's
 * own tree, so a change cannot sign for itself. An account has signed when the register holds its
 * number; the name beside it is for a reader. A file that is not a register is said to be wrong and
 * is never read as an empty one.
 *
 * @module release/cla-register
 */

import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { reasonOf } from '../pipeline/tested'

/** One signature of the register. */
export interface ClaSignature {
  /** The account's name as it was when it signed, for a reader. */
  readonly account: string
  /** The host's number of the account, which is what a signature is matched by. */
  readonly id: number
  /** When the account signed, as `2026-04-08T10:54:15Z`. */
  readonly signedAt: string
  /** The address of the comment it signed with. */
  readonly comment: string
}

/** The register as it was read. */
export interface ClaRegister {
  /** The signatures it holds; none where it is wrong. */
  readonly signatures: readonly ClaSignature[]
  /** What is wrong with it, one line each; none for a register that can be read. */
  readonly problems: readonly string[]
}

/** Runs git in the clone and answers what it printed. It throws where git fails. */
export type Git = (args: readonly string[]) => string

/** How a time of signing is written: the day and the second, in UTC. */
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/

/**
 * Whether a value is a text that says something.
 *
 * @param value - Any member of an entry
 * @returns True for a string that is not empty
 */
function isText(value: unknown): boolean {
  return typeof value === 'string' && value !== ''
}

/**
 * Whether a value is the number of an account.
 *
 * @param value - Any member of an entry
 * @returns True for a whole number above zero
 */
function isAccountNumber(value: unknown): boolean {
  return isSafeInteger(value) && (value as number) > 0
}

/**
 * Whether a value is a time of signing.
 *
 * @param value - Any member of an entry
 * @returns True for a string written as `2026-04-08T10:54:15Z`
 */
function isTime(value: unknown): boolean {
  return typeof value === 'string' && TIME.test(value)
}

/** Each member of a signature: its name, what makes it valid, and what a problem says it must be. */
const MEMBERS: readonly (readonly [keyof ClaSignature, (value: unknown) => boolean, string])[] = [
  ['account', isText, "the account's name"],
  ['id', isAccountNumber, "the account's number, a whole number above zero"],
  ['signedAt', isTime, 'the time of signing, written as 2026-04-08T10:54:15Z'],
  ['comment', isText, 'the address of the comment that signs'],
]

/**
 * Whether a value is an object with members.
 *
 * @param value - Anything the file holds
 * @returns True for an object that is neither null nor a list
 */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !isArray(value)
}

/**
 * What is wrong with one entry of the list.
 *
 * @param entry - The entry as the file holds it
 * @param index - Where it stands in the list, from zero
 * @returns One line for each member that is not what it must be, or one for an entry that is no object
 */
function entryProblems(entry: unknown, index: number): string[] {
  if (!isRecord(entry)) return [`signatures[${index}] must be an object with "account", "id", "signedAt" and "comment"`]
  return MEMBERS.flatMap(([member, valid, what]) => (valid(entry[member]) ? [] : [`signatures[${index}].${member} must be ${what}`]))
}

/**
 * A register that cannot be read.
 *
 * @param problems - What is wrong with it
 * @returns The register, holding no signature
 */
function wrong(problems: readonly string[]): ClaRegister {
  return { signatures: [], problems }
}

/**
 * Reads the register from the text of its file.
 *
 * @param text - The file's text, or null where there is no file, which is a register nobody has signed
 * @returns The signatures, or what is wrong with the file: text that is not JSON, no list under `signatures`, or an entry that is not a signature
 *
 * @example
 * ```typescript
 * readRegister(null) // => { signatures: [], problems: [] }
 * readRegister('{ "signatures": [{ "account": "octocat", "id": 0 }] }').problems
 * // => ['signatures[0].id must be the account\'s number, a whole number above zero', 'signatures[0].signedAt must be …', …]
 * ```
 */
export function readRegister(text: string | null): ClaRegister {
  if (text === null) return { signatures: [], problems: [] }
  let read: unknown
  try {
    read = parse(text)
  } catch (error) {
    return wrong([`it is not JSON: ${(error as Error).message}`])
  }
  const listed = isRecord(read) ? read['signatures'] : undefined
  if (!isArray(listed)) return wrong(['it must be an object whose "signatures" is a list'])
  const problems = listed.flatMap(entryProblems)
  return problems.length > 0 ? wrong(problems) : { signatures: listed as ClaSignature[], problems: [] }
}

/**
 * The text of the register as a revision of the clone holds it.
 *
 * @param git - Runs git in the clone
 * @param revision - The commit, branch or tag the register is read at
 * @param path - The register's file, workspace-relative
 * @returns The file's text, or null where the revision holds no such file
 * @throws {Error} Why git could not read the revision, in one line
 *
 * @example
 * ```typescript
 * const git: Git = (args) => execFileSync('git', [...args], { cwd: root, encoding: 'utf8' })
 * registerTextAt(git, 'origin/main', 'signatures.json') // => '{ "signatures": [] }\n'
 * ```
 */
export function registerTextAt(git: Git, revision: string, path: string): string | null {
  try {
    // why: a path the revision lacks lists nothing, while a revision the clone lacks fails the command, so a base that cannot be read is never taken for a register nobody has signed
    if (git(['ls-tree', '--name-only', revision, '--', path]).trim() === '') return null
    return git(['show', `${revision}:${path}`])
  } catch (error) {
    throw createError(reasonOf(error))
  }
}

/**
 * A signature as the register's file holds it, for a maintainer to add.
 *
 * @param signature - Who signed, when and with which comment
 * @returns The entry's lines, indented as an entry of the list is
 *
 * @example
 * ```typescript
 * entryLines({ account: 'octocat', id: 583231, signedAt: '2026-04-08T10:54:15Z', comment: 'https://example.test/changes/7#note-1' })
 * // => ['    {', '      "account": "octocat",', '      "id": 583231,', …, '    }']
 * ```
 */
export function entryLines(signature: ClaSignature): string[] {
  const { account, id, signedAt, comment } = signature
  return stringify({ account, id, signedAt, comment }, null, 2)
    .split(/\r?\n/)
    .map((line) => `    ${line}`)
}
