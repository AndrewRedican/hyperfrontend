import type { AuditFiles } from '../contract'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** An `AuditFiles` over one file held in memory, for specs: it records what was asked of it and lets a spec write the file by hand. */
export interface MemoryAuditFiles extends AuditFiles {
  /** The file as it is now, as text. */
  text(): string
  /** Replaces the whole file, as nothing but a spec could. */
  rewrite(text: string): void
  /** Adds text at the end of the file, as a second writer would. */
  write(text: string): void
  /** The length of every read that was asked, in order. */
  readonly reads: number[]
  /** The `flush` of every append that was asked, in order. */
  readonly flushes: boolean[]
  /** The directories that were asked for, in order. */
  readonly directories: string[]
}

/**
 * Writes one line of a log file as the file log does: the JSON of a record under its place, closed by a line feed.
 *
 * @param seq - The place the line claims.
 * @param members - What the line differs in from a bare `push` of the tenant `acme`.
 * @returns The line with its line feed.
 *
 * @example The first two lines of a tenant's file
 * ```typescript
 * files.rewrite(auditLine(1) + auditLine(2, { target: 'clock' }))
 * ```
 */
export function auditLine(seq: number, members: Record<string, unknown> = {}): string {
  return `${stringify({ seq, nonce: `n-${seq}`, tenant: 'acme', createdAt: 1700000000000 + seq, action: 'push', actor: null, target: null, detail: {}, ...members })}\n`
}

/**
 * Builds the file access of a log over one file in memory, whatever path is asked.
 *
 * @param initial - What the file holds at first; an empty text is a file that is not there.
 * @returns The stand-in.
 *
 * @example Playing a second writer in a spec
 * ```typescript
 * const files = memoryAuditFiles(auditLine(1))
 * files.write(auditLine(2))
 * files.size('/any/path') // the length of both lines
 * ```
 */
export function memoryAuditFiles(initial = ''): MemoryAuditFiles {
  let content = Buffer.from(initial, 'utf8')
  const reads: number[] = []
  const flushes: boolean[] = []
  const directories: string[] = []
  return {
    reads,
    flushes,
    directories,
    text: () => content.toString('utf8'),
    rewrite: (text) => {
      content = Buffer.from(text, 'utf8')
    },
    write: (text) => {
      content = Buffer.concat([content, Buffer.from(text, 'utf8')])
    },
    makeDirectory: (path) => {
      directories.push(path)
    },
    size: () => (content.length === 0 ? null : content.length),
    read: (_path, start, end) => {
      reads.push(end - start)
      return content.subarray(start, end)
    },
    append: (_path, bytes, flush) => {
      flushes.push(flush)
      content = Buffer.concat([content, bytes])
    },
  }
}
