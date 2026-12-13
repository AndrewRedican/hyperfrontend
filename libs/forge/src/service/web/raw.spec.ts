import type { Readable } from 'node:stream'
import type { BytesAnswer, PagesForge } from '../__test-utils__/pages'
import type { AddressTransfers, Pool } from '../git/slots'
import type { PageDeps, Visit } from './visit'
import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import { after, before } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { describe, expect, it, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { PICTURE, startPages } from '../__test-utils__/pages'
import { startForge } from '../__test-utils__/service'
import { WAIT_MS } from '../__test-utils__/wait'
import { createAddressTransfers, createPool } from '../git/slots'
import { RAW_BUFFERED_BYTES, streamBlob } from './raw'

/**
 * Keeps the headers that say what a file's bytes are and who may keep them.
 *
 * @param answer - An answer of the route.
 * @returns The status, the type, the length and the cache rule.
 */
function headOf(answer: BytesAnswer): readonly (number | string | undefined)[] {
  return [answer.status, answer.headers['content-type'], answer.headers['content-length'], answer.headers['cache-control']]
}

describe("a file's bytes", () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  before(async () => {
    pages = await startPages(temp.path, { big: true })
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('answers the bytes of a file at a branch', async () => {
    expect((await pages.bytes('GET', '/acme/public/raw/main/docs/guide.md')).body.toString('utf8')).toBe(
      '# Guide\n\nsecond line\nthird line, changed\n'
    )
  })

  it('answers the bytes of a file at a branch whose name holds a slash', async () => {
    expect((await pages.bytes('GET', '/acme/public/raw/feature/pages/docs/guide.md')).body.toString('utf8')).toBe(
      '# Guide\n\nsecond line\nthe branch changed this line\n'
    )
  })

  it('answers a file whose name needs encoding', async () => {
    expect((await pages.bytes('GET', '/acme/public/raw/main/docs/first%20steps%20%231%3F.md')).body.toString('utf8')).toBe('Widgets\n')
  })

  it('answers a symbolic link as the text of its target, and never what it points at', async () => {
    expect((await pages.bytes('GET', '/acme/public/raw/main/link')).body.toString('utf8')).toBe('docs/guide.md')
  })

  it('tells a browser to run, frame and guess nothing of a file', async () => {
    const { headers } = await pages.bytes('GET', '/acme/public/raw/main/docs/drawing.svg')
    expect([headers['x-content-type-options'], headers['content-security-policy'], headers['cross-origin-resource-policy']]).toEqual([
      'nosniff',
      "default-src 'none'; sandbox",
      'same-origin',
    ])
  })

  it.each([
    ['text as plain text', 'docs/guide.md', 'text/plain; charset=utf-8'],
    ['an SVG as plain text, since it can carry script', 'docs/drawing.svg', 'text/plain; charset=utf-8'],
    ['a file with a NUL in its first bytes as bytes', 'bin/data.bin', 'application/octet-stream'],
    ['a PNG as a picture', 'docs/logo.png', 'image/png'],
    ['a picture whose extension is in upper case as a picture', 'docs/photo.JPG', 'image/jpeg'],
  ])('serves %s', async (_name, path, type) => {
    expect((await pages.bytes('GET', `/acme/public/raw/main/${path}`)).headers['content-type']).toBe(type)
  })

  it('answers the bytes of a picture', async () => {
    expect((await pages.bytes('GET', '/acme/public/raw/main/docs/logo.png')).body.equals(PICTURE)).toBe(true)
  })

  it('lets any cache keep a file at a branch of a public repository for five minutes', async () => {
    expect((await pages.bytes('GET', '/acme/public/raw/main/docs/guide.md')).headers['cache-control']).toBe('public, max-age=300')
  })

  it('lets any cache keep a file at a commit of a public repository for ever', async () => {
    expect((await pages.bytes('GET', `/acme/public/raw/${pages.history.main}/docs/guide.md`)).headers['cache-control']).toBe(
      'public, max-age=31536000, immutable'
    )
  })

  it('keeps a file of a private repository out of shared caches, at a commit too', async () => {
    const answer = await pages.bytes('GET', `/acme/private/raw/${pages.history.first}/README.md`, { Cookie: pages.owner })
    expect(headOf(answer)).toEqual([200, 'text/plain; charset=utf-8', '8', 'private, no-cache'])
  })

  it.each([
    ['text', 'main/docs/guide.md'],
    ['a picture', 'main/docs/logo.png'],
    ['a binary file', 'main/bin/data.bin'],
    ['a file that is streamed', 'big/big/big.bin'],
  ])('answers the head of %s as it answers its bytes', async (_name, path) => {
    expect(headOf(await pages.bytes('HEAD', `/acme/public/raw/${path}`))).toEqual(
      headOf(await pages.bytes('GET', `/acme/public/raw/${path}`))
    )
  })

  it('sends no byte with a head', async () => {
    expect((await pages.bytes('HEAD', '/acme/public/raw/big/big/big.bin')).body).toHaveLength(0)
  })

  it('streams a file past what it reads whole, with its length', async () => {
    const answer = await pages.bytes('GET', '/acme/public/raw/big/big/big.bin')
    expect([...headOf(answer), answer.body.length > RAW_BUFFERED_BYTES, answer.body.equals(Buffer.alloc(1500000, 0))]).toEqual([
      200,
      'application/octet-stream',
      '1500000',
      'public, max-age=300',
      true,
      true,
    ])
  })

  it('streams a large text file as plain text', async () => {
    const answer = await pages.bytes('GET', '/acme/public/raw/big/big/big.txt')
    expect([...headOf(answer), answer.body.length]).toEqual([200, 'text/plain; charset=utf-8', '1260000', 'public, max-age=300', 1260000])
  })

  it('streams a large file to a person', async () => {
    expect((await pages.bytes('GET', '/acme/public/raw/big/big/big.bin', { Cookie: pages.owner })).body).toHaveLength(1500000)
  })

  it('gives every slot back once a streamed file was read', async () => {
    await pages.bytes('GET', '/acme/public/raw/big/big/big.bin')
    await expect(pages.idle()).resolves.toBeUndefined()
  })

  it.each([
    ['a directory', '/acme/public/raw/main/docs'],
    ['a submodule', '/acme/public/raw/main/vendor/lib'],
    ['a file the revision does not hold', '/acme/public/raw/main/docs/gone.md'],
    ['a revision the repository does not hold', '/acme/public/raw/gone/docs/guide.md'],
    ['a revision without a path', '/acme/public/raw/main'],
    ['a repository nobody may read', '/acme/private/raw/main/README.md'],
  ])('answers the bytes of %s as an unknown path', async (_name, path) => {
    expect((await pages.bytes('GET', path)).status).toBe(404)
  })
})

describe("a file past the instance's object bound", () => {
  const temp = useTempDir()

  it('is refused whole', async () => {
    const pages = await startPages(temp.path, { big: true })
    await pages.forge.stop()
    // how: the file was pushed under the default bound, and the instance is started again on its data with the smallest one
    const bounded = await startForge({
      dataDir: temp.resolve('data'),
      stores: pages.forge.stores,
      clock: pages.forge.clock,
      env: { FORGE_MAX_OBJECT_BYTES: '1048576' },
      options: { git: ['git'] },
    })
    // why: a repository answers 503 until the instance has looked at it once after its start
    const answer = await waitUntil(
      async () => {
        const sent = await bounded.send('GET', '/acme/public/raw/big/big/big.bin')
        return sent.status === 503 ? undefined : sent
      },
      { timeout: WAIT_MS }
    )
    await bounded.stop()
    expect(answer.status).toBe(413)
  })
})

/** The pools a stream takes from, and the parts of an instance it reads. */
interface Bench {
  /** The transport's pool, of two slots: one for nobody. */
  readonly pool: Pool
  /** The count of anonymous transfers per address. */
  readonly transfers: AddressTransfers
  /** What a stream is built from. */
  readonly deps: PageDeps
}

const VISIT = {
  anonymous: true,
  subject: { address: '203.0.113.9' },
  record: { id: 'r1' },
  repository: { directory: 'unused' },
} as unknown as Visit

/**
 * Refuses a child, as Git's runner does for a repository that is being removed.
 */
function refuseChild(): never {
  throw createError('repository-closing')
}

/**
 * Builds what a stream takes from.
 *
 * @param spawn - Starts the child of a stream; one that refuses every child when omitted.
 * @returns The pools and the parts.
 */
function bench(spawn: () => unknown = refuseChild): Bench {
  const clock = {
    now: () => 0,
    setTimeout: (callback: () => void, ms: number) => setTimeout(callback, ms),
    clearTimeout: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }
  const pool = createPool(2, clock)
  const transfers = createAddressTransfers()
  const runtime = {
    clock,
    pools: { transport: pool, transfers },
    values: { time: { FORGE_TRANSFER_CEILING: 1000 } },
    git: { spawn, end: () => undefined },
  }
  return {
    pool,
    transfers,
    deps: {
      runtime,
      registry: { transfers: { begin: () => () => undefined } },
      egress: { charge: () => promiseResolve() },
    } as unknown as PageDeps,
  }
}

describe('the stream of a large file', () => {
  it('gives up its wait for a slot when the request ends', async () => {
    const { pool, deps } = bench()
    const held = await pool.acquire(true, 0, new AbortController().signal)
    const request = new AbortController()
    const stream = streamBlob(deps, VISIT, 'b1', request.signal, {})
    request.abort()
    await expect(stream.finally(held)).rejects.toThrow('busy')
  })

  it('gives the address its transfer back when no slot came', async () => {
    const { pool, transfers, deps } = bench()
    const held = await pool.acquire(true, 0, new AbortController().signal)
    const request = new AbortController()
    request.abort()
    await streamBlob(deps, VISIT, 'b1', request.signal, {}).catch(() => held?.())
    expect([transfers.take('203.0.113.9'), transfers.take('203.0.113.9')].includes(null)).toBe(false)
  })

  it('answers a repository that is being removed as an unknown path', async () => {
    await expect(streamBlob(bench().deps, VISIT, 'b1', new AbortController().signal, {})).rejects.toThrow('not-found')
  })

  it('gives its slot back when the child cannot start', async () => {
    const { pool, deps } = bench()
    await streamBlob(deps, VISIT, 'b1', new AbortController().signal, {}).catch(() => undefined)
    expect(pool.inUse()).toBe(0)
  })

  it('reads on what the child writes once the body closed while it was full, so that the child can close', async () => {
    const stdout = new PassThrough()
    const { deps } = bench(() => assign(new EventEmitter(), { stdout }))
    const body = (await streamBlob(deps, VISIT, 'b1', new AbortController().signal, {})).body as Readable
    // how: one write of more than the body holds stops the reading of the child's output, as a client that reads nothing does
    stdout.write(Buffer.alloc(1048576))
    await waitUntil(() => stdout.isPaused(), { timeout: WAIT_MS })
    body.destroy()
    await once(body, 'close')
    expect(stdout.isPaused()).toBe(false)
  })
})
