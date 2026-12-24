import type { AuditReading } from './audit-entry'
import type { AuditEntry, AuditFiles, AuditPage, AuditRecord } from './contract'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { auditFields, auditPage, auditRecord, fieldsProblem } from './audit-entry'
import { storeError } from './store-error'

/** One tenant's file as a reader sees it: which of its lines are records, and where each begins. */
export interface AuditFileIndex {
  /**
   * Reads what the file gained since the last call and accepts the lines that are records.
   * Answers the nonce of each line it accepted, in order, so that a writer can tell whether its own line was one of them.
   */
  catchUp(): readonly unknown[]
  /** How many records have been accepted, which is the place of the newest. */
  count(): number
  /** One page of the records accepted so far. */
  page(reading: AuditReading): AuditPage
}

/** A line that parsed as an object with a numbered place. */
interface NumberedLine extends Record<string, unknown> {
  /** The place the line claims in its tenant's log. */
  readonly seq: number
}

// note: The most bytes asked of the file in one read, so that indexing a large log never holds it whole.
const PIECE_BYTES = 1048576

// note: How many records one read of a page fetches together, so that a filtered read does not open the file once per record.
const BLOCK_RECORDS = 128

const LINE_FEED = 10

const NO_BYTES = /*#__PURE__*/ Buffer.alloc(0)

/**
 * Reads one line of a log file as a numbered line.
 *
 * @param line - The bytes of the line, without its line feed.
 * @returns The parsed line, or `null` for an empty line, for text that is no JSON and for JSON that is no object with a numbered place.
 */
function numberedLine(line: Buffer): NumberedLine | null {
  let value: unknown
  try {
    value = parse(line.toString('utf8'))
  } catch {
    // why: an empty line and a line a killed writer cut short are passed over by every reader
    return null
  }
  const numbered = typeof value === 'object' && value !== null && !isArray(value) && typeof (value as NumberedLine).seq === 'number'
  return numbered ? (value as NumberedLine) : null
}

/**
 * Builds the reader of one tenant's log file. It reads the file through the functions it is given and holds no handle between two calls.
 * A reader accepts a line only when its place is the one after the last accepted: a line at or below that place lost a race and is passed over,
 * and a line above it is a gap. Bytes after the last line feed are an append in flight, or one that was cut, and are not read.
 *
 * @param files - The file access of the log.
 * @param path - The file of the tenant.
 * @param tenant - The tenant whose log the file is.
 * @returns The index, which has read nothing yet.
 * @throws {StoreError} From `catchUp` and `page`, with `store-corrupt`: a gap in the places, an accepted line of another tenant, a file shorter than it was, or an accepted line that is no record.
 *
 * @example Reading the newest records of a tenant's file
 * ```typescript
 * const index = auditFileIndex(files, join(root, `t-${sha256Hex('acme')}.jsonl`), 'acme')
 * index.catchUp()
 * index.count() // how many records the file holds
 * index.page(auditReading({ limit: 20 })).data // the newest twenty
 * ```
 */
export function auditFileIndex(files: AuditFiles, path: string, tenant: string): AuditFileIndex {
  // note: The byte at which each accepted record's line begins; the record at place n is at index n - 1.
  const offsets: number[] = []
  // note: How far the file has been read, always just past a line feed.
  let scanned = 0

  const read = (start: number, end: number): Buffer => {
    const bytes = files.read(path, start, end)
    // why: fewer bytes than the file had a moment ago means it was cut, and nothing read after that can be trusted
    if (bytes.byteLength !== end - start) {
      throw storeError('store-corrupt')
    }
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }
  const accept = (line: Buffer, nonces: unknown[]): void => {
    const numbered = numberedLine(line)
    if (numbered === null || numbered.seq <= offsets.length) {
      return
    }
    if (numbered.seq > offsets.length + 1 || numbered['tenant'] !== tenant) {
      throw storeError('store-corrupt')
    }
    offsets.push(scanned)
    nonces.push(numbered['nonce'])
  }
  const catchUp = (): readonly unknown[] => {
    const size = files.size(path) ?? 0
    if (size < scanned) {
      throw storeError('store-corrupt')
    }
    const nonces: unknown[] = []
    let carry = NO_BYTES
    for (let start = scanned; start < size; start += PIECE_BYTES) {
      const bytes = read(start, min(size, start + PIECE_BYTES))
      let from = 0
      for (let feed = bytes.indexOf(LINE_FEED); feed !== -1; feed = bytes.indexOf(LINE_FEED, from)) {
        const line = Buffer.concat([carry, bytes.subarray(from, feed)])
        accept(line, nonces)
        scanned += line.length + 1
        carry = NO_BYTES
        from = feed + 1
      }
      carry = Buffer.concat([carry, bytes.subarray(from)])
    }
    return nonces
  }
  const recordOf = (line: Buffer, place: number): AuditRecord => {
    const numbered = numberedLine(line)
    // why: an accepted line is one this log wrote, so anything else under its place means the file is not what was written
    if (numbered === null || fieldsProblem(numbered) !== null || !isSafeInteger(numbered['createdAt'])) {
      throw storeError('store-corrupt')
    }
    return auditRecord(place, tenant, numbered['createdAt'] as number, auditFields(numbered as unknown as AuditEntry))
  }
  const endOf = (place: number): number => (place < offsets.length ? offsets[place] : scanned)
  const reader = (): ((place: number) => AuditRecord) => {
    let first = 1
    let last = 0
    let block = NO_BYTES
    return (place) => {
      if (place < first || place > last) {
        first = place - ((place - 1) % BLOCK_RECORDS)
        last = min(offsets.length, first + BLOCK_RECORDS - 1)
        const pieces: Buffer[] = []
        for (let start = offsets[first - 1]; start < endOf(last); start += PIECE_BYTES) {
          pieces.push(read(start, min(endOf(last), start + PIECE_BYTES)))
        }
        block = Buffer.concat(pieces)
      }
      const start = offsets[place - 1] - offsets[first - 1]
      return recordOf(block.subarray(start, block.indexOf(LINE_FEED, start)), place)
    }
  }
  return freeze({
    catchUp,
    count: () => offsets.length,
    page: (reading: AuditReading) => auditPage(reading, 1, offsets.length, reader()),
  })
}
