import type { DeletionCode } from './deletion'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { readDeletionCode } from './deletion'
import { isSurface } from './surface'

/** What a rating answers: how useful one page was, or how satisfied the visitor is with the website as a whole. Never mixed into one score. */
export type Question = 'usefulness' | 'satisfaction'

/** What a report is. */
export type ReportKind = 'problem' | 'suggestion'

/** A rating, read. */
export interface Rating {
  /** The question it answers. */
  readonly question: Question
  /** The page it is about for `usefulness`; `null` for `satisfaction`, which is about the website as a whole. */
  readonly surface: string | null
  /** One to five stars. */
  readonly stars: number
}

/** A report, read. */
export interface Report {
  /** A problem or a suggestion. */
  readonly kind: ReportKind
  /** The page it is about, or `null` for the website as a whole. */
  readonly surface: string | null
  /** What the visitor wrote, its line ends made `\n` and its other control characters taken out. */
  readonly text: string
  /** The address the visitor gave to be answered, or `null`. */
  readonly contact: string | null
}

/** Why a submission is refused: the answer's code and the member at fault. */
export interface Refusal {
  /** `body-invalid` for a body that is not a submission of schema 1, `member-unknown` for a member the schema has not, `member-invalid` for a member outside its rule. */
  readonly code: 'body-invalid' | 'member-unknown' | 'member-invalid'
  /** The member at fault, or `null` for the whole body. */
  readonly member: string | null
}

/** The most bytes a rating's body may weigh. */
export const RATING_BYTES = 1024

/** The most bytes a report's body may weigh. */
export const REPORT_BYTES = 16384

/** The most bytes a deletion's body may weigh. */
export const DELETION_BYTES = 512

/** The longest text of a report, in characters. */
export const LONGEST_TEXT = 4000

/** The longest contact address, in characters. */
export const LONGEST_CONTACT = 254

// note: The members each submission may carry.
const RATING_MEMBERS: readonly string[] = freeze(['schema', 'question', 'surface', 'stars'])
const REPORT_MEMBERS: readonly string[] = freeze(['schema', 'kind', 'surface', 'text', 'contact'])
const DELETION_MEMBERS: readonly string[] = freeze(['schema', 'code'])

// note: Every control character of both blocks; the tab and the line feed among them are kept.
const CONTROL = /\p{Cc}/gu

// note: The local part of an address: visible characters but those that end or quote one.
const LOCAL = /^[^\s@<>()[\]\\,;:"]{1,64}$/u

// note: One label of a domain: 1 to 63 letters, digits and hyphens, in any script; that it neither starts nor ends with a hyphen is checked beside it.
const LABEL = /^[\p{L}\p{N}-]{1,63}$/u

/**
 * Builds a refusal.
 *
 * @param code - Its code.
 * @param member - The member at fault.
 * @returns The refusal, frozen.
 */
function refuse(code: Refusal['code'], member: string | null): Refusal {
  return freeze({ code, member })
}

/**
 * Tells whether a value is a refusal.
 *
 * @param value - A rating, a report, a deletion code, or a refusal.
 * @returns `true` for a refusal.
 */
export function isRefusal(value: Rating | Report | DeletionCode | Refusal): value is Refusal {
  return 'code' in value
}

/**
 * Reads the members of a body: it must be an object of schema 1 whose members are all the schema's.
 *
 * @param body - The body, parsed as JSON.
 * @param members - The members the schema has.
 * @returns The refusal, or `null` for a body whose members may be read.
 */
function shapeRefusal(body: unknown, members: readonly string[]): Refusal | null {
  if (typeof body !== 'object' || body === null || isArray(body) || (body as Record<string, unknown>)['schema'] !== 1) {
    return refuse('body-invalid', null)
  }
  const unknown = keys(body).find((member) => !members.includes(member))
  return unknown === undefined ? null : refuse('member-unknown', unknown)
}

/**
 * Reads a rating a visitor sent. `usefulness` names the page it is about and `satisfaction` names none, so a page's score and the website's
 * score are never the same number.
 *
 * @param body - The body, parsed as JSON.
 * @param sections - The sections of the website a surface may name.
 * @returns The rating, or why it is refused.
 *
 * @example A page's usefulness, and the website's satisfaction
 * ```typescript
 * readRating({ schema: 1, question: 'usefulness', surface: '/docs/libraries/server', stars: 4 }, ['/docs'])
 * // => { question: 'usefulness', surface: '/docs/libraries/server', stars: 4 }
 * readRating({ schema: 1, question: 'satisfaction', surface: '/docs', stars: 5 }, ['/docs'])
 * // => { code: 'member-unknown', member: 'surface' }
 * ```
 */
export function readRating(body: unknown, sections: readonly string[]): Rating | Refusal {
  const refused = shapeRefusal(body, RATING_MEMBERS)
  if (refused !== null) return refused
  const { question, surface, stars } = body as Readonly<Record<string, unknown>>
  if (question !== 'usefulness' && question !== 'satisfaction') return refuse('member-invalid', 'question')
  if (question === 'satisfaction' && surface !== undefined) return refuse('member-unknown', 'surface')
  if (question === 'usefulness' && !isSurface(surface, sections)) return refuse('member-invalid', 'surface')
  if (!isSafeInteger(stars) || (stars as number) < 1 || (stars as number) > 5) return refuse('member-invalid', 'stars')
  return freeze({ question, surface: question === 'usefulness' ? (surface as string) : null, stars: stars as number })
}

/**
 * Cleans a visitor's text: composed to one form, line ends made `\n`, every other control character but the tab taken out, and the space
 * around it trimmed. A character that only formats, such as a joiner some scripts need, is kept, and is escaped wherever it is shown.
 *
 * @param text - The text as sent.
 * @returns The text as kept.
 */
function cleanText(text: string): string {
  return text
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(CONTROL, (character) => (character === '\n' || character === '\t' ? character : ''))
    .trim()
}

/**
 * Tells whether a text is an address a visitor may be answered at: one `@`, a local part of visible characters, and a domain of at least two
 * labels. The address is not checked by sending to it: it is only what the visitor chose to give.
 *
 * @param text - The address, trimmed.
 * @returns `true` for an address.
 */
function isAddress(text: string): boolean {
  const parts = text.split('@')
  const labels = (parts[1] ?? '').split('.')
  return (
    text.length <= LONGEST_CONTACT &&
    parts.length === 2 &&
    LOCAL.test(parts[0] as string) &&
    labels.length >= 2 &&
    labels.every((label) => LABEL.test(label) && !label.startsWith('-') && !label.endsWith('-'))
  )
}

/**
 * Reads a report a visitor sent: a problem or a suggestion, about a page or about the website as a whole, with what the visitor wrote and,
 * only where the visitor chose to give one, an address to be answered at.
 *
 * @param body - The body, parsed as JSON.
 * @param sections - The sections of the website a surface may name.
 * @returns The report, or why it is refused.
 *
 * @example A problem with a page, and one with no text
 * ```typescript
 * readReport({ schema: 1, kind: 'problem', surface: '/docs/libraries/server', text: 'The example throws.\r\n' }, ['/docs'])
 * // => { kind: 'problem', surface: '/docs/libraries/server', text: 'The example throws.', contact: null }
 * readReport({ schema: 1, kind: 'problem', text: '   ' }, ['/docs'])
 * // => { code: 'member-invalid', member: 'text' }
 * ```
 */
export function readReport(body: unknown, sections: readonly string[]): Report | Refusal {
  const refused = shapeRefusal(body, REPORT_MEMBERS)
  if (refused !== null) return refused
  const { kind, surface, text, contact } = body as Readonly<Record<string, unknown>>
  if (kind !== 'problem' && kind !== 'suggestion') return refuse('member-invalid', 'kind')
  if (surface !== undefined && !isSurface(surface, sections)) return refuse('member-invalid', 'surface')
  const cleaned = typeof text === 'string' ? cleanText(text) : ''
  if (cleaned.length === 0 || cleaned.length > LONGEST_TEXT) return refuse('member-invalid', 'text')
  const address = typeof contact === 'string' ? contact.trim() : ''
  if (contact !== undefined && !isAddress(address)) return refuse('member-invalid', 'contact')
  return freeze({
    kind,
    surface: surface === undefined ? null : (surface as string),
    text: cleaned,
    contact: contact === undefined ? null : address,
  })
}

/**
 * Reads the deletion a visitor asked for: the code the service gave them with their report.
 *
 * @param body - The body, parsed as JSON.
 * @returns The report's id and the code's secret, or why the body is refused.
 *
 * @example
 * ```typescript
 * readDeletion({ schema: 1, code: 'fb-mxci7eo0-k7q2m9xw4t-0123456789abcdefghjkmnpqrs' })
 * // => { id: '001796601600000-k7q2m9xw4t', secret: '0123456789abcdefghjkmnpqrs' }
 * readDeletion({ schema: 1, code: 'fb-mxci7eo0-k7q2m9xw4t' }) // => { code: 'member-invalid', member: 'code' }
 * ```
 */
export function readDeletion(body: unknown): DeletionCode | Refusal {
  const refused = shapeRefusal(body, DELETION_MEMBERS)
  if (refused !== null) return refused
  const { code } = body as Readonly<Record<string, unknown>>
  return (typeof code === 'string' ? readDeletionCode(code) : null) ?? refuse('member-invalid', 'code')
}
