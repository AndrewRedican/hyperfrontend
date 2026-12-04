import type { MemoryAuditFiles } from './__test-utils__/memory-audit-files'
import type { AuditFileIndex } from './audit-file-index'
import { describe, expect, it } from '@hyperfrontend/testing'
import { auditLine, memoryAuditFiles } from './__test-utils__/memory-audit-files'
import { auditReading } from './audit-entry'
import { auditFileIndex } from './audit-file-index'
import { isStoreError } from './store-error'

const MEBIBYTE = 1048576

/**
 * Builds an index over a file in memory.
 *
 * @param text - What the file holds at first.
 * @returns The file and its index, which has read nothing yet.
 */
const indexOver = (text = ''): { files: MemoryAuditFiles; index: AuditFileIndex } => {
  const files = memoryAuditFiles(text)
  return { files, index: auditFileIndex(files, '/logs/t-acme.jsonl', 'acme') }
}

/**
 * Reads how many records a file holds for a reader.
 *
 * @param text - The whole file.
 * @returns The count after one catch-up.
 */
const accepted = (text: string): number => {
  const { index } = indexOver(text)
  index.catchUp()
  return index.count()
}

/**
 * Reads the code a call is refused with.
 *
 * @param call - The call under test.
 * @returns The code of the store's failure it threw, or what else happened.
 */
const thrownCode = (call: () => unknown): string => {
  try {
    call()
  } catch (error) {
    return isStoreError(error) ? error.code : 'not a store error'
  }
  return 'returned'
}

/**
 * Lists the ids of the newest page of an index.
 *
 * @param index - The index to read.
 * @param query - The query of the read.
 * @returns The ids, newest first.
 */
const ids = (index: AuditFileIndex, query: Parameters<typeof auditReading>[0] = {}): string[] =>
  index.page(auditReading(query)).data.map((record) => record.id)

// note: A detail of sixteen members of 256 three-byte characters each, so that one line passes twelve kibibytes.
const WIDE_DETAIL = Object.fromEntries('abcdefghijklmnop'.split('').map((name) => [name, '€'.repeat(256)]))

describe('auditFileIndex, the rule for a line', () => {
  it('accepts the lines whose places follow one another from 1', () => {
    expect(accepted(auditLine(1) + auditLine(2) + auditLine(3))).toBe(3)
  })

  it.each([
    ['an empty line', '\n'],
    ['a line that is no JSON', '{"seq":2,"nonce"\n'],
    ['a line that is a number', '2\n'],
    ['a line that is null', 'null\n'],
    ['a line that is an array', '[2]\n'],
    ['an object without a place', '{"tenant":"acme"}\n'],
    ['an object whose place is text', '{"seq":"2","tenant":"acme"}\n'],
    ['a line at a place already accepted', auditLine(1, { nonce: 'lost-the-race' })],
    ['a line below the place already accepted', auditLine(0)],
  ])('passes over %s', (_name, line) => {
    expect(accepted(auditLine(1) + line + auditLine(2))).toBe(2)
  })

  it('reads a line that ends in a carriage return and a line feed', () => {
    expect(accepted(auditLine(1).slice(0, -1) + '\r\n')).toBe(1)
  })

  it('refuses a line whose place leaves a gap', () => {
    const { index } = indexOver(auditLine(1) + auditLine(3))
    expect(thrownCode(() => index.catchUp())).toBe('store-corrupt')
  })

  it('refuses the gap again at the next catch-up, with the lines before it still accepted once', () => {
    const { index } = indexOver(auditLine(1) + auditLine(3))
    thrownCode(() => index.catchUp())
    expect([thrownCode(() => index.catchUp()), index.count()]).toEqual(['store-corrupt', 1])
  })

  it('refuses an accepted line of another tenant', () => {
    const { index } = indexOver(auditLine(1) + auditLine(2, { tenant: 'globex' }))
    expect(thrownCode(() => index.catchUp())).toBe('store-corrupt')
  })

  it('leaves the bytes after the last line feed unread', () => {
    expect(accepted(auditLine(1) + auditLine(2).slice(0, -1))).toBe(1)
  })

  it('accepts a cut line once its line feed has landed', () => {
    const { files, index } = indexOver(auditLine(1) + auditLine(2).slice(0, 20))
    index.catchUp()
    files.write(auditLine(2).slice(20))
    index.catchUp()
    expect(index.count()).toBe(2)
  })
})

describe('auditFileIndex, the catch-up', () => {
  it('answers the nonce of each line it accepted, in order', () => {
    const { index } = indexOver(auditLine(1) + auditLine(1, { nonce: 'lost' }) + auditLine(2))
    expect(index.catchUp()).toEqual(['n-1', 'n-2'])
  })

  it('reads nothing when the file gained nothing', () => {
    const { files, index } = indexOver(auditLine(1))
    index.catchUp()
    files.reads.length = 0
    expect([index.catchUp(), files.reads]).toEqual([[], []])
  })

  it('reads only what the file gained', () => {
    const { files, index } = indexOver(auditLine(1) + auditLine(2))
    index.catchUp()
    files.reads.length = 0
    files.write(auditLine(3))
    index.catchUp()
    expect(files.reads).toEqual([auditLine(3).length])
  })

  it('reads a file that is not there as an empty log', () => {
    expect(accepted('')).toBe(0)
  })

  it('refuses a file that is shorter than it was', () => {
    const { files, index } = indexOver(auditLine(1) + auditLine(2))
    index.catchUp()
    files.rewrite(auditLine(1))
    expect(thrownCode(() => index.catchUp())).toBe('store-corrupt')
  })

  it('refuses a read that gives fewer bytes than the file had', () => {
    const files = memoryAuditFiles(auditLine(1))
    const index = auditFileIndex(
      { ...files, read: (path, start, end) => files.read(path, start, end).subarray(0, 5) },
      '/logs/t.jsonl',
      'acme'
    )
    expect(thrownCode(() => index.catchUp())).toBe('store-corrupt')
  })

  it('FA-11 indexes a file of 3 MiB in pieces of at most 1 MiB', () => {
    let text = ''
    for (let seq = 1; text.length < 3 * MEBIBYTE; seq += 1) {
      text += auditLine(seq, { target: 't'.repeat(200) })
    }
    const { files, index } = indexOver(text)
    index.catchUp()
    expect({
      pieces: files.reads.length,
      largest: Math.max(...files.reads),
      whole: files.reads.reduce((sum, length) => sum + length, 0),
    }).toEqual({
      pieces: 4,
      largest: MEBIBYTE,
      whole: text.length,
    })
  })

  it('accepts a line that lies across the boundary of two pieces', () => {
    const lines: string[] = []
    for (let seq = 1, length = 0; length < MEBIBYTE + 4096; seq += 1) {
      lines.push(auditLine(seq, { target: 't'.repeat(200) }))
      length += lines[seq - 1].length
    }
    const text = lines.join('')
    // note: the boundary falls inside a line unless the byte before it is a line feed
    expect([text[MEBIBYTE - 1] === '\n', accepted(text)]).toEqual([false, lines.length])
  })
})

describe('auditFileIndex, a page', () => {
  it('reads the records of a page through their offsets', () => {
    const { index } = indexOver(
      auditLine(1, { target: 'a' }) + 'not a record\n' + auditLine(2, { target: 'b' }) + auditLine(3, { target: 'c' })
    )
    index.catchUp()
    expect(index.page(auditReading({ limit: 2 })).data.map((record) => `${record.id}:${record.target}`)).toEqual(['3:c', '2:b'])
  })

  it('builds each record from its line: the tenant, the time and the fields', () => {
    const actor = {
      issuer: 'https://id.example',
      subject: 'user-41',
      tenant: 'globex',
      credential: { kind: 'session', id: 'sid-7', via: null },
    }
    const { index } = indexOver(auditLine(1, { actor, target: 'clock', detail: { files: 12 } }))
    index.catchUp()
    expect(index.page(auditReading(undefined)).data).toEqual([
      { id: '1', tenant: 'acme', createdAt: 1700000000001, action: 'push', actor, target: 'clock', detail: { files: 12 } },
    ])
  })

  it('reads a walk of more records than one block holds', () => {
    let text = ''
    for (let seq = 1; seq <= 300; seq += 1) {
      text += auditLine(seq)
    }
    const { index } = indexOver(text)
    index.catchUp()
    expect(ids(index, { limit: 200, after: '250' })).toEqual(Array.from({ length: 200 }, (_unused, place) => `${249 - place}`))
  })

  it('fetches the records of one block together', () => {
    let text = ''
    for (let seq = 1; seq <= 100; seq += 1) {
      text += auditLine(seq)
    }
    const { files, index } = indexOver(text)
    index.catchUp()
    files.reads.length = 0
    ids(index, { limit: 100 })
    expect(files.reads).toEqual([text.length])
  })

  it('reads a block larger than 1 MiB in pieces', () => {
    let text = ''
    for (let seq = 1; seq <= 128; seq += 1) {
      text += auditLine(seq, { detail: WIDE_DETAIL })
    }
    const { files, index } = indexOver(text)
    index.catchUp()
    files.reads.length = 0
    const read = ids(index, { limit: 3 })
    expect({ read, pieces: files.reads.length, largest: Math.max(...files.reads) }).toEqual({
      read: ['128', '127', '126'],
      pieces: 2,
      largest: MEBIBYTE,
    })
  })

  it.each([
    ['is no JSON any more', '{"seq":1,"tenant":"acme","createdAt":1700000000001,"action":"push","actor":null,"target":nul'],
    ['holds an action outside its rule', '{"seq":1,"tenant":"acme","createdAt":1700000000001,"action":"Push it","actor":null}'],
    ['holds a time that is no integer', '{"seq":1,"tenant":"acme","createdAt":"yesterday","action":"push","actor":null}'],
  ])('refuses an accepted line that %s', (_name, line) => {
    const sound = '{"seq":1,"tenant":"acme","createdAt":1700000000001,"action":"push","actor":null,"target":null}'
    const { files, index } = indexOver(`${sound}\n`)
    index.catchUp()
    files.rewrite(`${line.padEnd(sound.length, ' ')}\n`)
    expect(thrownCode(() => index.page(auditReading(undefined)))).toBe('store-corrupt')
  })
})
