import type { Route, Step } from '@hyperfrontend/server'
import type { Identified } from '@hyperfrontend/server/identity'
import type { LineStore } from '@hyperfrontend/server/store'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { chain, guard, httpError, route } from '@hyperfrontend/server'
import { requireRole } from '@hyperfrontend/server/identity'

/** What the writers' route works with. */
export interface WriterRouteOptions {
  /** The lines. */
  readonly lines: LineStore
  /** Who is calling: the identity step of every route. */
  readonly callers: Step<object, Identified>
  /** Counts the calls of one writer. */
  readonly callLimit: Step<Identified>
  /** The clock, in milliseconds since the epoch. */
  readonly now: () => number
}

/** One line, read. */
export interface WrittenLine {
  /** When its writer wrote it, in milliseconds since the epoch. */
  readonly at: number
  /** The text. */
  readonly line: string
}

/** A batch of lines as a writer sends it, before it is read. */
interface LinesBody {
  /** The version of the shape. */
  readonly schema?: unknown
  /** The lines. */
  readonly lines?: unknown
}

/** One line as a writer sends it, before it is read. */
interface SentLine {
  /** When it was written. */
  readonly at?: unknown
  /** The text. */
  readonly line?: unknown
}

// note: The most lines one call may carry, and the most bytes of its body.
const MOST_LINES = 500
const MOST_BODY_BYTES = 262144

// note: The longest text kept of one line, in UTF-16 units, which is the longest the kernel's shipper sends; the rest is cut, so what a query answers is bounded by its limit.
const LINE_UNITS = 8192

/**
 * Reads the lines a writer sent.
 *
 * @param body - The batch, parsed as JSON.
 * @param now - The time, in milliseconds since the epoch: a line from a clock ahead of this one is taken as written now, so no line outlives its age.
 * @returns The lines in the order they were sent, each cut at 8,192 characters.
 * @throws {HttpError} 400 `lines-invalid` for a body that is not `{ "schema": 1, "lines": [{ "at", "line" }] }` with 1 to 500 lines.
 */
export function readLines(body: unknown, now: number): WrittenLine[] {
  const batch = body as LinesBody | null
  const lines = batch?.lines
  if (batch?.schema !== 1 || !isArray(lines) || lines.length === 0 || lines.length > MOST_LINES) {
    throw httpError(400, 'lines-invalid')
  }
  return lines.map((item: unknown) => {
    const sent = item as SentLine | null
    if (!isSafeInteger(sent?.at) || (sent?.at as number) < 0 || typeof sent?.line !== 'string') {
      throw httpError(400, 'lines-invalid')
    }
    return freeze({ at: min(sent.at as number, now), line: sent.line.slice(0, LINE_UNITS) })
  })
}

/**
 * The route a writer sends its lines to. They are kept under the name of the key the call carries, and nothing of the body says otherwise.
 *
 * @param options - The store, the identity step, the limit and the clock.
 * @returns The route, by name.
 */
export function writerRoutes(options: WriterRouteOptions): Readonly<Record<string, Route>> {
  return {
    write: route(
      'POST',
      '/v1/lines',
      guard(chain(options.callers, requireRole('lines:write'), options.callLimit), async (request, context) => {
        const lines = readLines(await request.body.json(MOST_BODY_BYTES), options.now())
        await options.lines.append(context.principal.subject, lines)
        context.annotate('writer', context.principal.subject)
        context.annotate('lines', lines.length)
        return { status: 204, headers: { 'Cache-Control': 'no-store' }, body: null }
      })
    ),
  }
}
