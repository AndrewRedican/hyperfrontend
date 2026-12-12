import type { ForgeStores } from './runtime'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { storeLease } from '@hyperfrontend/server/store'
import { describe, expect, it, jest, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { refusedForge, SETTINGS, startForge } from './__test-utils__/service'
import { recordingShield } from './__test-utils__/shield'
import { memoryStores } from './__test-utils__/stores'
import { WAIT_MS } from './__test-utils__/wait'
import { dataLayout, writeInstanceMark } from './data-dir'
import { defineForge, runForge } from './define'

const STAND_IN = fileURLToPath(new URL('./__test-utils__/stand-in-git.ts', import.meta.url))

/**
 * Builds memory stores that record when they are closed.
 *
 * @returns The stores and the record.
 */
function closingStores(): { stores: ForgeStores; closed: string[] } {
  const closed: string[] = []
  const stores = memoryStores(() => 0)
  return { stores: { ...stores, close: async () => void closed.push('stores') }, closed }
}

/** The instance lease in another process's hands, on stores that tell when a start was refused it. */
interface HeldLease {
  /** The stores, whose lease another process holds. */
  readonly stores: ForgeStores
  /** Lets the lease go, as the other process would. */
  release(): Promise<void>
  /** Settles once a start has been refused the lease and has begun its wait for the next try. */
  readonly waiting: Promise<void>
  /** How many times a start asked for the lease and was refused. */
  refusals(): number
}

/**
 * Builds memory stores whose instance lease another process holds, and watches the lease for a start that is refused it.
 *
 * @returns The stores, the release, the wait and the count.
 */
async function heldLease(): Promise<HeldLease> {
  const stores = memoryStores(() => 0)
  const other = storeLease(stores.keyValue, 'forge', { holder: 'other' })
  await other.acquire('instance', 30000)
  let refusals = 0
  let begun: () => void = () => undefined
  const waiting = new Promise<void>((resolve) => {
    begun = resolve
  })
  const keyValue: ForgeStores['keyValue'] = {
    ...stores.keyValue,
    compareAndSet: async (tenant, key, expected, next, options) => {
      const taken = await stores.keyValue.compareAndSet(tenant, key, expected, next, options)
      if (!taken && key === 'lease/instance' && expected === null) {
        refusals += 1
        // why: a refused start goes on to its wait without a turn of the loop, since the stores answer from memory, so by the next turn it waits
        setImmediate(begun)
      }
      return taken
    },
  }
  return { stores: { ...stores, keyValue }, release: () => other.release('instance'), waiting, refusals: () => refusals }
}

/**
 * Tells whether a process has ended, by a signal that is delivered to none.
 *
 * @param pid - The process id.
 * @returns `true` once no such process runs.
 */
function hasEnded(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return false
  } catch {
    return true
  }
}

describe('defineForge', () => {
  const temp = useTempDir()

  it('answers its readiness once started', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/readyz')
    await forge.stop()
    expect(answer.status).toBe(200)
  })

  it('answers not ready once its lease has run out and another process holds it', async () => {
    const forge = await startForge({ dataDir: temp.path })
    forge.clock.now += 30001
    await storeLease(forge.stores.keyValue, 'forge', { holder: 'other' }).acquire('instance', 30000)
    const answer = await forge.send('GET', '/readyz')
    await forge.stop()
    expect(answer.status).toBe(503)
  })

  it('listens on every interface when it names none', async () => {
    const forge = await startForge({ dataDir: temp.path, env: { HOST: undefined } })
    const answer = await forge.send('GET', '/healthz')
    await forge.stop()
    expect(answer.status).toBe(200)
  })

  it('answers its liveness', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/healthz')
    await forge.stop()
    expect(answer.status).toBe(200)
  })

  it('answers the 404 for a path no route knows, with no shield', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/wp-login.php')
    await forge.stop()
    expect(answer.status).toBe(404)
  })

  it('stops with the exit code 0 and closes its shield, its lease and its stores', async () => {
    const { stores, closed } = closingStores()
    const shield = recordingShield()
    const forge = await startForge({ dataDir: temp.path, stores, options: { shield: () => shield } })
    const code = await forge.stop()
    const free = await storeLease(stores.keyValue, 'forge', { holder: 'next' }).acquire('instance', 30000)
    expect({ code, shield: shield.closed.count, free, closed }).toEqual({ code: 0, shield: 1, free: true, closed: ['stores'] })
  })

  it('opens SQLite stores in the data directory when given none', async () => {
    const forge = await startForge({ dataDir: temp.path, options: { openStores: undefined, now: undefined } })
    await forge.stop()
    expect(existsSync(temp.resolve('forge.db'))).toBe(true)
  })

  it('refuses to start with settings that have problems, naming each', async () => {
    const run = await refusedForge({ dataDir: temp.path, settings: { ...SETTINGS, namespaces: ['healthz'], tokenPrefix: 'x' } })
    expect({ exitCode: run.exitCode, output: run.output }).toEqual({
      exitCode: 1,
      output: expect.stringContaining('Invalid Forge settings:'),
    })
  })

  it('refuses to start when a cross-check fails', async () => {
    const run = await refusedForge({ dataDir: temp.path, env: { FORGE_PUSH_TIMEOUT: '2h' } })
    expect(run.output).toContain('FORGE_PUSH_TIMEOUT must be at most FORGE_TRANSFER_CEILING.')
  })

  it('refuses to start without a data directory', async () => {
    const run = await refusedForge({ dataDir: temp.resolve('missing') })
    expect(run.output).toContain('FORGE_DATA_DIR must name an existing directory.')
  })

  it('refuses to start with an old Git', async () => {
    const run = await refusedForge({ dataDir: temp.path, options: { git: [process.execPath, STAND_IN, 'version:git version 2.20.0'] } })
    expect(run.output).toContain('git 2.20.0 is older than 2.32.0, which Forge needs')
  })

  // why: the start waits out Git's whole 5 s and the child's end is awaited after it, and a loaded Windows runner starts and ends a child several times slower, so the bound is the work's own, not the default
  it('refuses to start with a Git that does not answer', async () => {
    const idFile = temp.resolve('stand-in.pid')
    const run = await refusedForge({ dataDir: temp.path, options: { git: [process.execPath, STAND_IN, `silent:${idFile}`] } })
    // why: the start is refused as the child is told to end, and on Windows a directory a running child works in cannot be removed
    await waitUntil(() => hasEnded(Number(readFileSync(idFile, 'utf8'))), { timeout: WAIT_MS })
    expect(run.output).toContain('git --version did not answer within 5 s')
  }, 60_000)

  it('refuses to start without Git, never naming the command', async () => {
    const run = await refusedForge({ dataDir: temp.path, env: { FORGE_GIT: temp.resolve('secret-git-path') } })
    expect({ found: run.output.includes('git was not found'), named: run.output.includes('secret-git-path') }).toEqual({
      found: true,
      named: false,
    })
  })

  it('refuses a data directory of another instance and closes the stores', async () => {
    const { stores, closed } = closingStores()
    writeInstanceMark(dataLayout(temp.path), { tenant: 'forge', instance: 'e'.repeat(32) })
    const run = await refusedForge({ dataDir: temp.path, stores })
    expect({ output: run.output.includes('the stores hold no instance'), closed }).toEqual({ output: true, closed: ['stores'] })
  })

  it('refuses a data directory of another tenant', async () => {
    const stores = memoryStores(() => 0)
    const first = await startForge({ dataDir: temp.path, stores })
    await first.stop()
    const run = await refusedForge({ dataDir: temp.path, stores, settings: { ...SETTINGS, tenant: 'beta' } })
    expect(run.output).toContain('the stores hold no instance; this data directory belongs to tenant forge')
  })

  it('starts again on its own data directory and stores', async () => {
    const stores = memoryStores(() => 0)
    const first = await startForge({ dataDir: temp.path, stores })
    await first.stop()
    const second = await startForge({ dataDir: temp.path, stores })
    expect(await second.stop()).toBe(0)
  })

  it('waits for a lease another process lets go of', async () => {
    const lease = await heldLease()
    const starting = startForge({ dataDir: temp.path, stores: lease.stores })
    // why: let go only once the start was refused, so the start is seen to wait and try again, however fast or slow it boots
    await lease.waiting
    await lease.release()
    const forge = await starting
    expect({ exitCode: await forge.stop(), refusals: lease.refusals() }).toEqual({ exitCode: 0, refusals: 1 })
  })

  it('stops waiting for a lease when it is told to stop', async () => {
    const lease = await heldLease()
    // why: the stop is sent once the start waits, never after a fixed time, which a slow boot outlasts and then never waits at all
    const run = await refusedForge({ dataDir: temp.path, stores: lease.stores, stopWhen: lease.waiting })
    // why: two refusals are the one before the wait and the one the stop woke it for, so a start that never waited fails here and not in the coverage
    expect({ output: run.output, refusals: lease.refusals() }).toEqual({ output: 'stopping cause=signal signal=SIGTERM\n', refusals: 2 })
  })

  it('releases its lease and its stores when its listener cannot start', async () => {
    const { stores, closed } = closingStores()
    const shield = recordingShield()
    const run = await refusedForge({ dataDir: temp.path, stores, env: { HOST: '203.0.113.250' }, options: { shield: () => shield } })
    const free = await storeLease(stores.keyValue, 'forge', { holder: 'next' }).acquire('instance', 30000)
    expect({ exitCode: run.exitCode !== 0, free, shield: shield.closed.count, closed }).toEqual({
      exitCode: true,
      free: true,
      shield: 1,
      closed: ['stores'],
    })
  })
})

describe('the options of defineForge', () => {
  it.each([
    ['a member nobody names', { extra: 1 }, '"extra" is not an option of defineForge.'],
    ['a relative module', { readmeWorker: 'worker.mjs' }, '"readmeWorker" must be a URL or an absolute path'],
    ['a module as a file URL string', { readmeWorker: 'file:///srv/worker.mjs' }, '"readmeWorker" must be a URL or an absolute path'],
    ['a stylesheet over its bound', { stylesheet: 'a'.repeat(65537) }, '"stylesheet" must be at most 65,536 bytes.'],
  ])('refuses %s', (_name, over, message) => {
    expect(() => defineForge({ settings: SETTINGS, ...over } as Parameters<typeof defineForge>[0])).toThrow(message)
  })

  it.each([
    ['a module as a URL', { readmeWorker: new URL('file:///srv/worker.mjs') }],
    // why: a file URL without a drive letter has no path on Windows, so the absolute path is taken from this file's own place
    ['a module as an absolute path', { readmeWorker: fileURLToPath(new URL('./worker.mjs', import.meta.url)) }],
    ['a stylesheet within its bound', { stylesheet: 'a'.repeat(65536) }],
  ])('takes %s', (_name, over) => {
    expect(defineForge({ settings: SETTINGS, ...over }).startTimeoutMs).toBe(120000)
  })

  it('hands the runner the settings as they were written', () => {
    expect(defineForge({ settings: SETTINGS }).immutable).toBe(SETTINGS)
  })

  it('runs as a process of its own, ending it with the code of its environment check', async () => {
    const codes: number[] = []
    const fake = Object.assign(new EventEmitter(), {
      env: {},
      platform: process.platform,
      stdout: { write: (_text: string, done?: () => void) => done?.() },
      stderr: { write: (_text: string, done?: () => void) => done?.() },
      exit: (code: number) => void codes.push(code),
    })
    jest.stubGlobal('process', fake)
    const running = runForge({ settings: SETTINGS })
    jest.restoreAllMocks()
    expect({ code: await running, codes }).toEqual({ code: 78, codes: [78] })
  })
})
