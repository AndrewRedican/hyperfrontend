/* lint-disable workspace/lib-require-jsdoc-example */
import type { QueryPair } from '../address/parts'
import type { RestAnswer } from './answer'
import type { HostRecord } from './record'
import type { HostRest } from './transport'
import { ceil } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { queryOf } from '../address/parts'
import { forgeError, isForgeError } from '../error'
import { jsonOf, TOO_LARGE } from './answer'
import { recordsOf } from './record'

/** A route that lists records. */
export interface RestList {
  /** The path below the repository's routes. */
  readonly path: string
  /** What the host is asked to filter and sort by. */
  readonly query: readonly QueryPair[]
  /** How many records a page is asked for and the host's word for it, or null for a route that answers every record at once. */
  readonly size: PageSize | null
  /** The refusals that say there is no such list, which then reads as one that holds nothing. */
  readonly absent: readonly number[]
}

/** How a host is asked for a page of a length. */
export interface PageSize {
  /** The host's name for the length in a query. */
  readonly name: string
  /** The length. */
  readonly count: number
  /** The length asked for once a page was larger than is read: that many of the largest records a host holds fit in one answer. */
  readonly fewer: number
}

// note: The most records one question reads. Past it the answer is not known, which is said, never guessed.
const MAX_RECORDS = 10_000

// note: The relation that says another page follows, quoted or bare.
const NEXT = /\brel="?next"?/

// note: The relations a list's pages are linked by. A header without any of them is about something else, such as what a proxy adds.
const PAGING = /\brel="?(?:next|prev|first|last)"?/

/**
 * Tells whether another page follows. The address a host gives for it is never read, so it can lead nowhere.
 *
 * @param answer - The page.
 * @param length - How many records it held.
 * @param count - How many were asked for.
 * @returns Whether to ask for the next page number.
 */
function hasNext(answer: RestAnswer, length: number, count: number): boolean {
  const link = answer.headers.get('link') ?? ''
  return PAGING.test(link) ? NEXT.test(link) : length >= count
}

/**
 * Reads a list page by page until a record passes a test.
 *
 * @param rest - Makes a call.
 * @param list - The route.
 * @param count - How many records a page is asked for.
 * @param test - The test, given each record in the host's order.
 * @returns The first record that passes, or null once the last page held none.
 */
async function walk(rest: HostRest, list: RestList, count: number, test: (row: HostRecord) => boolean): Promise<HostRecord | null> {
  const { path, query, size, absent } = list
  for (let page = 1; page <= ceil(MAX_RECORDS / count); page += 1) {
    const paging: readonly QueryPair[] =
      size === null
        ? []
        : [
            [size.name, `${count}`],
            ['page', `${page}`],
          ]
    const answer = await rest({ method: 'GET', path: `${path}${queryOf([...query, ...paging])}`, absent })
    if (answer === null) {
      return null
    }
    const listed = jsonOf(answer)
    const found = recordsOf(listed).find(test)
    if (found !== undefined) {
      return found
    }
    if (size === null || !hasNext(answer, (listed as readonly unknown[]).length, count)) {
      return null
    }
  }
  throw forgeError('unavailable', `The list at ${path} holds more than ${MAX_RECORDS} records, and its end was not read.`, {
    detail: 'too-many-records',
  })
}

/**
 * Reads a list in pages of the usual length, and from its start again in shorter ones where a page was larger than is read.
 *
 * @param list - The route.
 * @param read - Reads the list in pages of a length.
 * @returns What the reading that fitted answered.
 */
async function inPagesThatFit<T>(list: RestList, read: (count: number) => Promise<T>): Promise<T> {
  const { size } = list
  if (size === null) {
    return read(1)
  }
  try {
    return await read(size.count)
  } catch (error) {
    if (isForgeError(error) && error.detail === TOO_LARGE) {
      return read(size.fewer)
    }
    throw error
  }
}

/**
 * Finds the first record of a list that passes a test, reading no further than it has to.
 *
 * @param rest - Makes a call.
 * @param list - The route.
 * @param test - The test, given each record in the host's order.
 * @returns The record, or null where the list holds none.
 */
export function firstRecord(rest: HostRest, list: RestList, test: (row: HostRecord) => boolean): Promise<HostRecord | null> {
  return inPagesThatFit(list, (count) => walk(rest, list, count, test))
}

/**
 * Reads a list to its end.
 *
 * @param rest - Makes a call.
 * @param list - The route.
 * @returns Every record, in the host's order; none for a list that is not there.
 */
export function everyRecord(rest: HostRest, list: RestList): Promise<readonly HostRecord[]> {
  return inPagesThatFit(list, async (count) => {
    const rows: HostRecord[] = []
    await walk(rest, list, count, (row) => {
      rows.push(row)
      return false
    })
    return rows
  })
}
