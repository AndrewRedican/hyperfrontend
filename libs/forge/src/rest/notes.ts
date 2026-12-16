/* lint-disable workspace/lib-require-jsdoc-example */
import type { ForgeError } from '../error'
import { forgeError, isForgeError } from '../error'

/** A note on a change request, as far as it is read. */
export interface HostNote {
  /** The host's name for it. */
  readonly id: string
  /** Its Markdown. */
  readonly body: string
}

/** What a host can do with the notes of one change request. */
export interface NoteRoutes {
  /** Every note, the oldest first. */
  list(): Promise<readonly HostNote[]>
  /** Posts a note. */
  post(body: string): Promise<unknown>
  /** Replaces the text of a note. */
  edit(id: string, body: string): Promise<unknown>
  /** Removes a note. One that is already gone is removed. */
  remove(id: string): Promise<unknown>
}

// note: A word of a key. Single hyphens join them, so a key holds nothing that could end the comment it stands in.
const WORD = /^[a-z0-9]+$/

// note: The longest key.
const MAX_KEY = 64

/**
 * Writes the line a note of a key starts with: an HTML comment, which no host shows.
 *
 * @param key - What the note is about, in words joined by hyphens.
 * @returns The line, without its end.
 */
export function noteMarker(key: string): string {
  if (key.length > MAX_KEY || !key.split('-').every((word) => WORD.test(word))) {
    throw forgeError('refused', `A note's key is at most ${MAX_KEY} lower-case letters, digits and single hyphens between them.`, {
      detail: 'note-key',
    })
  }
  return `<!-- hyperfrontend-${key} -->`
}

/**
 * Tells whether a note's first line is a marker. A note that quotes one, or holds it further down, is somebody's own.
 *
 * @param body - The note's Markdown.
 * @param marker - The line a note of the key starts with.
 * @returns Whether the note is the key's.
 */
function isMarked(body: string, marker: string): boolean {
  return body === marker || body.startsWith(`${marker}\n`) || body.startsWith(`${marker}\r\n`)
}

/**
 * Does something a host may refuse for one note and allow for another.
 *
 * @param act - The call, made once.
 * @returns The refusal, or null once it is done. Any other failure rejects.
 */
async function refusalOf(act: () => Promise<unknown>): Promise<ForgeError | null> {
  try {
    await act()
    return null
  } catch (error) {
    if (isForgeError(error) && error.kind === 'refused') {
      return error
    }
    throw error
  }
}

/**
 * Keeps at most one note of a key: edits the oldest one, or posts one where there is none, and removes the others; with no body, removes
 * them all. A note the host will not let the token touch is somebody else's: it is passed over while a body is kept, so it can never
 * hold the note back, and is the rejection, after every other is gone, when the note is to be removed.
 *
 * @param routes - The notes of the change request.
 * @param key - What the note is about, in words joined by hyphens.
 * @param body - The Markdown to keep, or null to remove it.
 */
export async function keepNote(routes: NoteRoutes, key: string, body: string | null): Promise<void> {
  const marker = noteMarker(key)
  const notes = (await routes.list()).filter((note) => isMarked(note.body, marker))
  let kept = false
  let refusal: ForgeError | null = null
  for (const { id } of notes) {
    if (body === null || kept) {
      refusal = (await refusalOf(() => routes.remove(id))) ?? refusal
    } else {
      kept = (await refusalOf(() => routes.edit(id, `${marker}\n${body}`))) === null
    }
  }
  if (body !== null && !kept) {
    await routes.post(`${marker}\n${body}`)
  }
  if (body === null && refusal !== null) {
    throw refusal
  }
}
