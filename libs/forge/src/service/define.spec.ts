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
import { DEFAULT_THEME } from './web/theme'

const STAND_IN = fileURLToPath(new URL('./__test-utils__/stand-in-git.ts', import.meta.url))

// note: A look of an instance's own: a colour for each scheme, the mark at the top of every page, and the icon a browser shows.
const TONE = { light: '#123456', dark: '#abcdef' }
const MARK = '<svg id="own-mark" viewBox="0 0 16 16"><path d="M2 2h12v12H2z" fill="currentColor"/></svg>'
const ICON = '<svg xmlns="http://www.w3.org/2000/svg" id="own-icon" viewBox="0 0 16 16"><path d="M2 2h12v12H2z"/></svg>'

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
    ['the stylesheet an instance once brought', { stylesheet: 'a { color: red }' }, '"stylesheet" is not an option of defineForge.'],
    ['a relative module', { readmeWorker: 'worker.mjs' }, '"readmeWorker" must be a URL or an absolute path'],
    ['a module as a file URL string', { readmeWorker: 'file:///srv/worker.mjs' }, '"readmeWorker" must be a URL or an absolute path'],
    ['a theme that is no object', { theme: 'dark' }, '"theme" must have every member of ForgeTheme and no other.'],
    [
      'a theme that lacks a member',
      { theme: { syntax: DEFAULT_THEME.syntax, fonts: DEFAULT_THEME.fonts } },
      '"theme" must have every member of ForgeTheme and no other.',
    ],
    [
      'a theme with a member left undefined',
      { theme: { ...DEFAULT_THEME, ink: undefined } },
      '"theme.ink" must be a light and a dark colour',
    ],
    [
      'a theme with a member too many',
      { theme: { ...DEFAULT_THEME, glow: TONE } },
      '"theme" must have every member of ForgeTheme and no other.',
    ],
    [
      'a theme with a colour by its name',
      { theme: { ...DEFAULT_THEME, ink: { light: 'black', dark: '#fff' } } },
      '"theme.ink" must be a light and a dark colour',
    ],
    [
      'a theme with a colour for one scheme',
      { theme: { ...DEFAULT_THEME, accent: { light: '#123456' } } },
      '"theme.accent" must be a light and a dark colour',
    ],
    [
      'a theme whose syntax lacks a member',
      { theme: { ...DEFAULT_THEME, syntax: {} } },
      '"theme.syntax" must have every member of ForgeSyntax and no other.',
    ],
    [
      'a theme whose font is a declaration',
      { theme: { ...DEFAULT_THEME, fonts: { text: 'x; } body { display: none', code: 'monospace' } } },
      '"theme.fonts" must be a text and a code font stack',
    ],
    ['marks that are no object', { marks: '<svg></svg>' }, '"marks" must be an object.'],
    ['a mark nobody names', { marks: { logo: '<svg></svg>' } }, '"marks.logo" is not a mark of an instance.'],
    ['a mark that is the address of a picture', { marks: { mark: '/logo.png' } }, '"marks.mark" must be an SVG of at most 16,384 bytes'],
    [
      'an icon that holds a script',
      { marks: { icon: '<svg><script>alert(1)</script></svg>' } },
      '"marks.icon" must be an SVG of at most 16,384 bytes',
    ],
    [
      'a mark over its bound',
      { marks: { mark: `<svg>${' '.repeat(16384)}</svg>` } },
      '"marks.mark" must be an SVG of at most 16,384 bytes',
    ],
    ['conventions that are no object', { conventions: 'conventional' }, '"conventions" must be an object.'],
    ['a convention nobody names', { conventions: { order: () => 0 } }, '"conventions.order" is not a convention Forge reads.'],
    [
      'a way to read commits that is no function',
      { conventions: { classify: 'conventional' } },
      '"conventions.classify" must be a function.',
    ],
    [
      'an order of versions that is no function',
      { conventions: { compareVersions: 1 } },
      '"conventions.compareVersions" must be a function.',
    ],
  ])('refuses %s, and names the member', (_name, over, message) => {
    expect(() => defineForge({ settings: SETTINGS, ...over } as unknown as Parameters<typeof defineForge>[0])).toThrow(message)
  })

  it('says everything that is wrong with the options at once, a line for each', () => {
    expect(() =>
      defineForge({ settings: SETTINGS, stylesheet: '', theme: 1, marks: 1, conventions: 1 } as unknown as Parameters<
        typeof defineForge
      >[0])
    ).toThrow(
      [
        'Invalid Forge options:',
        '  - "stylesheet" is not an option of defineForge.',
        '  - "theme" must have every member of ForgeTheme and no other.',
        '  - "marks" must be an object.',
        '  - "conventions" must be an object.',
      ].join('\n')
    )
  })

  it.each([
    ['a module as a URL', { readmeWorker: new URL('file:///srv/worker.mjs') }],
    // why: a file URL without a drive letter has no path on Windows, so the absolute path is taken from this file's own place
    ['a module as an absolute path', { readmeWorker: fileURLToPath(new URL('./worker.mjs', import.meta.url)) }],
    ['a theme of its own colours', { theme: { ...DEFAULT_THEME, accent: TONE } }],
    ['marks of its own', { marks: { mark: MARK, icon: ICON } }],
    ['one mark of its own', { marks: { mark: MARK } }],
    ['no mark at all', { marks: {} }],
    ['conventions of its own', { conventions: { classify: () => null, compareVersions: () => null } }],
    ['one convention of its own', { conventions: { classify: () => null } }],
    ['no convention at all', { conventions: {} }],
    ['a look and conventions left out by name', { theme: undefined, marks: undefined, conventions: undefined }],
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

describe('the look of an instance', () => {
  const temp = useTempDir()

  /**
   * Starts an instance, reads its home page and one of the files the page links, and stops it.
   *
   * @param dataDir - A directory of the spec's own.
   * @param options - The look the instance brings.
   * @param file - The name of the linked file to read.
   * @returns The home page and the file's text.
   */
  const shown = async (
    dataDir: string,
    options: Parameters<typeof startForge>[0]['options'],
    file: string
  ): Promise<readonly [page: string, linked: string]> => {
    const forge = await startForge({ dataDir, ...(options === undefined ? {} : { options }) })
    const page = (await forge.send('GET', '/')).body
    const linked = (await forge.send('GET', page.match(`/-/assets/[0-9a-f]{16}/${file}`)?.[0] ?? '/-/assets/none')).body
    await forge.stop()
    return [page, linked]
  }

  it('writes the colours of its theme into the stylesheet every page links', async () => {
    const [, sheet] = await shown(temp.path, { theme: { ...DEFAULT_THEME, accent: TONE } }, 'forge.css')
    expect([sheet.includes('#123456'), sheet.includes('#abcdef')]).toEqual([true, true])
  })

  it("writes none of another theme's colours into the stylesheet of an instance without a theme", async () => {
    const [, sheet] = await shown(temp.path, undefined, 'forge.css')
    expect([sheet.includes('#123456'), sheet.includes('#abcdef')]).toEqual([false, false])
  })

  it('draws its own mark at the top of every page', async () => {
    const [page] = await shown(temp.path, { marks: { mark: MARK, icon: ICON } }, 'icon.svg')
    expect(page).toContain(`<a class="mark" href="/" aria-label="Spec Forge">${MARK}</a>`)
  })

  it('serves its own icon for a browser to show', async () => {
    const [, icon] = await shown(temp.path, { marks: { mark: MARK, icon: ICON } }, 'icon.svg')
    expect(icon).toBe(ICON)
  })

  it('draws a plain mark and serves a plain icon where it brings none', async () => {
    const [page, icon] = await shown(temp.path, undefined, 'icon.svg')
    expect([page.includes('own-mark'), icon.includes('own-icon'), icon.startsWith('<svg')]).toEqual([false, false, true])
  })
})

describe('an instance served over https', () => {
  const temp = useTempDir()

  it('keeps a preference in a cookie a browser sends over https alone', async () => {
    const forge = await startForge({ dataDir: temp.path, env: { FORGE_ORIGIN: 'https://code.example' } })
    const answer = await forge.send('GET', '/-/prefer?look=dark&back=%2Facme')
    await forge.stop()
    expect(answer.headers.get('set-cookie')).toBe('forge-look=dark; Path=/; Max-Age=31536000; SameSite=Lax; Secure')
  })

  it('names the canonical address of a page from its https origin', async () => {
    const forge = await startForge({ dataDir: temp.path, env: { FORGE_ORIGIN: 'https://code.example' } })
    const answer = await forge.send('GET', '/-/about')
    await forge.stop()
    expect(answer.body).toContain('<link rel="canonical" href="https://code.example/-/about">')
  })
})

describe('an instance served over http on the machine itself', () => {
  const temp = useTempDir()

  it('keeps a preference in a cookie a browser sends back over http', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/prefer?stance=trace&back=%2Facme')
    await forge.stop()
    expect(answer.headers.get('set-cookie')).toBe('forge-stance=trace; Path=/; Max-Age=31536000; SameSite=Lax')
  })
})
