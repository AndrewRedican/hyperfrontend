import type { MemoryAuditFiles } from './__test-utils__/memory-audit-files'
import type { AuditFiles, AuditLog } from './contract'
import { spawn } from 'node:child_process'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { codeOf } from './__test-utils__/harness'
import { auditLine, memoryAuditFiles } from './__test-utils__/memory-audit-files'
import { fileAuditLog } from './audit-file'
import { sha256Hex } from './rules'

const ENTRY = { action: 'push', actor: null, target: 'mine' }

// note: The append of the file log written out in plain JavaScript, as another program would write it: no lock, a line feed in front, a read back.
const WRITER = `
import { appendFileSync, readFileSync } from 'node:fs'
const [path, writer] = process.argv.slice(1)
const accepted = () => {
  let text = ''
  try { text = readFileSync(path, 'utf8') } catch {}
  const nonces = []
  for (const line of text.slice(0, text.lastIndexOf('\\n') + 1).split('\\n')) {
    let record = null
    try { record = JSON.parse(line) } catch {}
    if (record !== null && record.seq === nonces.length + 1) nonces.push(record.nonce)
  }
  return nonces
}
for (let count = 0; count < 200; count += 1) {
  for (let written = false; !written; ) {
    const seq = accepted().length + 1
    const nonce = writer + '-' + count + '-' + seq
    const record = { seq, nonce, tenant: 'acme', createdAt: Date.now(), action: 'push', actor: null, target: writer, detail: {} }
    appendFileSync(path, '\\n' + JSON.stringify(record) + '\\n')
    written = accepted()[seq - 1] === nonce
  }
}
`

/**
 * Builds a log over a file in memory whose appends a spec can step in front of.
 *
 * @param initial - What the file holds at first.
 * @param before - Runs ahead of each append with the number of the append, from 1, as a second writer that gets there first.
 * @returns The file and the log.
 */
const logOver = (
  initial = '',
  before: (files: MemoryAuditFiles, count: number) => void = () => undefined
): { files: MemoryAuditFiles; log: AuditLog } => {
  const files = memoryAuditFiles(initial)
  let appends = 0
  const append: AuditFiles['append'] = (path, bytes, flush) => {
    appends += 1
    before(files, appends)
    files.append(path, bytes, flush)
  }
  return { files, log: fileAuditLog({ root: '/logs' }, { files: { ...files, append }, now: () => 1700000000000 }) }
}

/**
 * Lists a page as places and targets.
 *
 * @param log - The log to read.
 * @returns The newest page, newest first.
 */
const targets = async (log: AuditLog): Promise<string[]> => (await log.read('acme')).data.map((record) => `${record.id}:${record.target}`)

/**
 * Runs one writer process to its end.
 *
 * @param path - The file of the tenant.
 * @param writer - The name the process writes into its records.
 * @returns The exit code of the process.
 */
const runWriter = (path: string, writer: string): Promise<number | null> =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', WRITER, path, writer], { stdio: 'ignore' })
    child.once('error', reject)
    child.once('close', resolve)
  })

describe('fileAuditLog, a file that other writers and crashes left', () => {
  it('FA-4 ignores the tail of a file that ends in a cut line', async () => {
    const { log } = logOver(auditLine(1, { target: 'whole' }) + auditLine(2, { target: 'cut' }).slice(0, 30))
    expect(await targets(log)).toEqual(['1:whole'])
  })

  it('FA-4 starts the next append with a line feed and resolves it with the next id', async () => {
    const { files, log } = logOver(auditLine(1, { target: 'whole' }) + auditLine(2, { target: 'cut' }).slice(0, 30))
    const record = await log.append('acme', ENTRY)
    expect({
      id: record.id,
      behind: files.text().slice(auditLine(1, { target: 'whole' }).length + 30)[0],
      read: await targets(log),
    }).toEqual({
      id: '2',
      behind: '\n',
      read: ['2:mine', '1:whole'],
    })
  })

  it('FA-5 passes over a line that does not parse when the next id follows it', async () => {
    const { log } = logOver(`${auditLine(1, { target: 'first' })}{"seq":2,"non\n${auditLine(2, { target: 'second' })}`)
    expect(await targets(log)).toEqual(['2:second', '1:first'])
  })

  it('FA-6 rejects a read of a file with a gap with store-corrupt', async () => {
    expect(await codeOf(logOver(auditLine(1) + auditLine(3)).log.read('acme'))).toBe('store-corrupt')
  })

  it('FA-6 rejects an append to a file with a gap with store-corrupt', async () => {
    expect(await codeOf(logOver(auditLine(1) + auditLine(3)).log.append('acme', ENTRY))).toBe('store-corrupt')
  })

  it('FA-6 writes nothing to a file with a gap', async () => {
    const { files, log } = logOver(auditLine(1) + auditLine(3))
    await codeOf(log.append('acme', ENTRY))
    expect(files.text()).toBe(auditLine(1) + auditLine(3))
  })

  it('FA-6 rejects a file that holds a line of another tenant with store-corrupt', async () => {
    const { log } = logOver(auditLine(1) + auditLine(2, { tenant: 'globex' }))
    expect([await codeOf(log.read('acme')), await codeOf(log.append('acme', ENTRY))]).toEqual(['store-corrupt', 'store-corrupt'])
  })

  it('FA-6 rejects a file that is shorter than it was with store-corrupt', async () => {
    const { files, log } = logOver(auditLine(1) + auditLine(2))
    await log.read('acme')
    files.rewrite(auditLine(1))
    expect([await codeOf(log.read('acme')), await codeOf(log.append('acme', ENTRY))]).toEqual(['store-corrupt', 'store-corrupt'])
  })
})

describe('fileAuditLog, an append that meets another writer', () => {
  it('FA-7 resolves with the id after the one a second writer took', async () => {
    const { log } = logOver('', (files, count) => {
      if (count === 1) {
        files.write(auditLine(1, { target: 'theirs' }))
      }
    })
    expect((await log.append('acme', ENTRY)).id).toBe('2')
  })

  it('FA-7 reads both records afterwards, and passes over the line that lost', async () => {
    const { files, log } = logOver('', (memory, count) => {
      if (count === 1) {
        memory.write(auditLine(1, { target: 'theirs' }))
      }
    })
    await log.append('acme', ENTRY)
    expect({
      read: await targets(log),
      lines: files
        .text()
        .split(/\n/)
        .filter((line) => line !== '').length,
    }).toEqual({
      read: ['2:mine', '1:theirs'],
      lines: 3,
    })
  })

  it('FA-8 rejects with store-busy when a second writer takes the id 64 times in a row', async () => {
    const { log } = logOver('', (files, count) => files.write(auditLine(count, { target: 'theirs' })))
    expect(await codeOf(log.append('acme', ENTRY))).toBe('store-busy')
  })

  it('FA-8 writes its line 64 times before it gives up', async () => {
    const { files, log } = logOver('', (memory, count) => memory.write(auditLine(count, { target: 'theirs' })))
    await codeOf(log.append('acme', ENTRY))
    expect(files.flushes.length).toBe(64)
  })

  it('resolves on the 64th write when the id is free at last', async () => {
    const { log } = logOver('', (files, count) => {
      if (count < 64) {
        files.write(auditLine(count, { target: 'theirs' }))
      }
    })
    expect((await log.append('acme', ENTRY)).id).toBe('64')
  })

  it('writes again when nothing was accepted under the id it expected', async () => {
    const files = memoryAuditFiles(auditLine(1))
    let appends = 0
    const append: AuditFiles['append'] = (path, bytes, flush) => {
      appends += 1
      // note: the first write is lost whole, as a line glued to a cut one is to every reader
      files.append(path, appends === 1 ? Buffer.from('{"cut', 'utf8') : bytes, flush)
    }
    const log = fileAuditLog({ root: '/logs' }, { files: { ...files, append } })
    const record = await log.append('acme', ENTRY)
    expect({ id: record.id, writes: appends, read: await targets(log) }).toEqual({ id: '2', writes: 2, read: ['2:mine', '1:null'] })
  })

  it('writes its record twice when an append that rejected after its line landed is tried again', async () => {
    const files = memoryAuditFiles()
    let sizes = 0
    const size: AuditFiles['size'] = (path) => {
      sizes += 1
      if (sizes === 2) {
        throw new Error('the read back failed')
      }
      return files.size(path)
    }
    const log = fileAuditLog({ root: '/logs' }, { files: { ...files, size } })
    const first = await codeOf(log.append('acme', ENTRY))
    await log.append('acme', ENTRY)
    expect({ first, read: await targets(log) }).toEqual({ first: 'store-failed', read: ['2:mine', '1:mine'] })
  })
})

describe('fileAuditLog, two processes', () => {
  const directory = useTempDir({ prefix: 'hf-audit-writers-' })

  it('FA-13 leaves ids 1 to 400, each once, after two processes appended 200 records each', async () => {
    const path = directory.resolve(`t-${sha256Hex('acme')}.jsonl`)
    const exits = await Promise.all([runWriter(path, 'left'), runWriter(path, 'right')])
    const log = fileAuditLog({ root: directory.path })
    const ids: string[] = []
    const writers: Record<string, number> = { left: 0, right: 0 }
    for (let after: string | undefined = '401'; after !== undefined; ) {
      const page = await log.read('acme', { limit: 200, after })
      for (const record of page.data) {
        ids.push(record.id)
        writers[record.target as string] += 1
      }
      after = page.after
    }
    expect({ exits, ids, writers }).toEqual({
      exits: [0, 0],
      ids: Array.from({ length: 400 }, (_unused, place) => `${400 - place}`),
      writers: { left: 200, right: 200 },
    })
  })
})
