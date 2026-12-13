import type { Worker } from 'node:worker_threads'
import type { ServiceClock, ServiceEvent } from '@hyperfrontend/server'
import type { Deferred } from '@hyperfrontend/testing'
import type { ReadmeOutcome, ReadmeRenderer } from './readme'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach } from 'node:test'
import { createDeferred, describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { STAND_IN, STAND_IN_MODULE } from '../__test-utils__/readme-worker'
import { createReadme, joinReadme, README_DEADLINE_MS, README_KEPT_BYTES, README_MOST_WAITING, README_WAIT_MS } from './readme'

/** A timer a renderer set on the hand clock. */
interface HandTimer {
  /** How long it was set for. */
  readonly ms: number
  /** Fires it, unless it was cleared or has fired. */
  fire(): void
}

/** A clock whose timers a spec fires by hand, so no case waits out a bound. */
interface HandClock {
  /** The clock a renderer is built on. */
  readonly clock: ServiceClock
  /** Waits for a timer to be set. */
  armed(count: number): Promise<HandTimer>
}

/** A renderer of a case and what it was built on. */
interface Bench {
  /** The renderer. */
  readonly readme: ReadmeRenderer
  /** Its clock. */
  readonly hand: HandClock
  /** Everything it reported. */
  readonly reports: ServiceEvent[]
  /** The exit of each worker it started, in order. */
  readonly exits: Promise<void>[]
}

const EARLY_MODULE = new URL('../__test-utils__/readme-worker-early.ts', import.meta.url)
// note: a module that ends without serving: it only declares a constant
const SILENT_MODULE = new URL('../__test-utils__/wait.ts', import.meta.url)
const RENDERED: ReadmeOutcome = { kind: 'rendered', parts: ['<p>hello</p>'], html: false }
const GAVE_UP: ReadmeOutcome = { kind: 'gave-up' }
const BUSY: ReadmeOutcome = { kind: 'busy' }
// note: how many characters a kept README of this many rendered characters leaves room for sixteen of, and not seventeen
const SIXTEENTH = README_KEPT_BYTES / 16 - 1024

const opened: ReadmeRenderer[] = []
const watchers: ((worker: Worker) => void)[] = []

/**
 * Builds a hand clock.
 *
 * @returns The clock and the wait for its timers.
 */
function handClock(): HandClock {
  const timers: Deferred<HandTimer>[] = []
  let set = 0
  const slot = (index: number): Deferred<HandTimer> => (timers[index] ??= createDeferred<HandTimer>())
  return {
    clock: {
      now: () => 0,
      setTimeout: (callback, ms) => {
        const timer = { ms, live: true, fire: () => void (timer.live && ((timer.live = false), callback())) }
        slot(set).resolve(timer)
        set += 1
        return timer
      },
      clearTimeout: (handle) => void ((handle as { live: boolean }).live = false),
    },
    armed: (count) => slot(count - 1).promise,
  }
}

/**
 * Builds a renderer that is closed after the case, whatever the case came to, and its worker with it.
 *
 * @param module - The worker module, or `undefined` for none.
 * @returns The renderer, its clock, its reports and its workers' exits.
 */
function benchOf(module: URL | string | undefined): Bench {
  const hand = handClock()
  const reports: ServiceEvent[] = []
  const exits: Promise<void>[] = []
  const watch = (worker: Worker): void => {
    const exit = createDeferred()
    worker.once('exit', () => exit.resolve())
    exits.push(exit.promise)
  }
  process.on('worker', watch)
  watchers.push(watch)
  const readme = createReadme({ module, clock: hand.clock, report: (event) => void reports.push(event) })
  opened.push(readme)
  return { readme, hand, reports, exits }
}

/**
 * Builds a renderer on the stand-in module.
 *
 * @returns The renderer, its clock, its reports and its workers' exits.
 */
function bench(): Bench {
  return benchOf(STAND_IN_MODULE)
}

/**
 * Starts a render that never answers and waits until the worker holds it.
 *
 * @param on - The bench.
 * @returns The render's deadline and its outcome.
 */
async function spinning(on: Bench): Promise<{ deadline: HandTimer; outcome: Promise<ReadmeOutcome> }> {
  const outcome = on.readme.render('spinning', STAND_IN.spin)
  return { deadline: await on.hand.armed(2), outcome }
}

/**
 * Renders READMEs of a sixteenth of what the map keeps, one after another.
 *
 * @param readme - The renderer.
 * @param from - The first README's number.
 * @param to - The number after the last README's.
 */
async function fill(readme: ReadmeRenderer, from: number, to: number): Promise<void> {
  for (let index = from; index < to; index++) await readme.render(`fill-${index}`, `${STAND_IN.fill}${SIXTEENTH}:${index}`)
}

afterEach(async () => {
  for (const watch of watchers.splice(0)) process.off('worker', watch)
  await Promise.all(opened.splice(0).map((readme) => readme.close()))
})

describe('createReadme', () => {
  const temp = useTempDir()

  it('is enabled with a worker module', () => {
    expect(bench().readme.enabled).toBe(true)
  })

  it('is not enabled without a worker module', () => {
    expect(benchOf(undefined).readme.enabled).toBe(false)
  })

  it('renders a README on its worker', async () => {
    expect(await bench().readme.render('a', 'hello')).toEqual(RENDERED)
  })

  it('says a README held HTML', async () => {
    const source = JSON.stringify({ kind: 'root', children: [{ kind: 'html', value: '<b>' }] })
    expect(await bench().readme.render('a', source)).toEqual({ kind: 'rendered', parts: [], html: true })
  })

  it('answers the targets the page resolves as the worker wrote them', async () => {
    const source = JSON.stringify({ kind: 'root', children: [{ kind: 'image', url: 'logo.png', alt: 'Logo' }] })
    expect(await bench().readme.render('a', source)).toEqual({
      kind: 'rendered',
      parts: [{ target: 'logo.png', as: 'img', inner: 'Logo' }],
      html: false,
    })
  })

  it('keeps nothing for a blob id it never rendered', () => {
    expect(bench().readme.cached('a')).toBeNull()
  })

  it('keeps a rendered README by its blob id', async () => {
    const { readme } = bench()
    await readme.render('a', 'hello')
    expect(readme.cached('a')).toEqual(RENDERED)
  })

  it('posts nothing for a blob id it keeps', async () => {
    const { readme } = bench()
    await readme.render('a', 'hello')
    expect(await readme.render('a', STAND_IN.spin)).toEqual(RENDERED)
  })

  it('posts one render for two pages that ask at once', () => {
    const { readme } = bench()
    expect(readme.render('a', 'hello')).toBe(readme.render('a', 'hello'))
  })

  it('renders one README after another', async () => {
    const { readme } = bench()
    const [, second] = await Promise.all([readme.render('a', 'one'), readme.render('b', 'two')])
    expect(second).toEqual({ kind: 'rendered', parts: ['<p>two</p>'], html: false })
  })

  it('gives up on a README its parser throws on', async () => {
    expect(await bench().readme.render('a', STAND_IN.throw)).toEqual(GAVE_UP)
  })

  it('keeps the give-up of a README its parser throws on', async () => {
    const { readme } = bench()
    await readme.render('a', STAND_IN.throw)
    expect(await readme.render('a', 'hello')).toEqual(GAVE_UP)
  })

  it('bounds a posted render by the deadline', async () => {
    const { deadline } = await spinning(bench())
    expect(deadline.ms).toBe(README_DEADLINE_MS)
  })

  it('gives up on a render that reaches its deadline', async () => {
    const { deadline, outcome } = await spinning(bench())
    deadline.fire()
    expect(await outcome).toEqual(GAVE_UP)
  })

  it('does not keep the first deadline of a blob id', async () => {
    const on = bench()
    const { deadline, outcome } = await spinning(on)
    deadline.fire()
    await outcome
    expect(on.readme.cached('spinning')).toBeNull()
  })

  it('renders the blob id of a first deadline again, on a new worker', async () => {
    const on = bench()
    const { deadline, outcome } = await spinning(on)
    deadline.fire()
    await outcome
    expect(await on.readme.render('spinning', 'hello')).toEqual(RENDERED)
  })

  it('keeps the second deadline of a blob id', async () => {
    const on = bench()
    const first = await spinning(on)
    first.deadline.fire()
    await first.outcome
    const second = on.readme.render('spinning', STAND_IN.spin)
    ;(await on.hand.armed(4)).fire()
    await second
    expect(on.readme.cached('spinning')).toEqual(GAVE_UP)
  })

  it('renders what waited once a deadline ended the worker', async () => {
    const on = bench()
    const { deadline } = await spinning(on)
    const waited = on.readme.render('a', 'hello')
    deadline.fire()
    expect(await waited).toEqual(RENDERED)
  })

  it('gives up on a README whose render passes the memory limit', async () => {
    expect(await bench().readme.render('a', STAND_IN.allocate)).toEqual(GAVE_UP)
  })

  it('keeps the give-up of a render that passed the memory limit', async () => {
    const { readme } = bench()
    await readme.render('a', STAND_IN.allocate)
    expect(readme.cached('a')).toEqual(GAVE_UP)
  })

  it('gives up on the render a worker held when it ended', async () => {
    expect(await bench().readme.render('a', STAND_IN.exit)).toEqual(GAVE_UP)
  })

  it('does not keep the give-up of a worker that ended', async () => {
    const { readme } = bench()
    await readme.render('a', STAND_IN.exit)
    expect(readme.cached('a')).toBeNull()
  })

  it('starts a new worker after one ended while it held a render', async () => {
    const { readme } = bench()
    await readme.render('a', STAND_IN.exit)
    expect(await readme.render('a', 'hello')).toEqual(RENDERED)
  })

  it('starts a new worker after one ended while it held nothing', async () => {
    const { readme, exits } = bench()
    await readme.render('a', STAND_IN.leave)
    await exits[0]
    expect(await readme.render('b', 'hello')).toEqual(RENDERED)
  })

  it('takes nothing but parts or a give-up for an answer', async () => {
    expect(await bench().readme.render('a', STAND_IN.stray)).toEqual({ kind: 'rendered', parts: ['<p>stray</p>'], html: false })
  })

  it('takes no answer while it posted no render', async () => {
    expect(await benchOf(EARLY_MODULE).readme.render('a', 'hello')).toEqual(RENDERED)
  })

  it('gives up when the module cannot be read', async () => {
    expect(await benchOf(join(temp.path, 'gone.mjs')).readme.render('a', 'hello')).toEqual(GAVE_UP)
  })

  it('reports a module that cannot be read', async () => {
    const { readme, reports } = benchOf(join(temp.path, 'gone.mjs'))
    await readme.render('a', 'hello')
    expect(reports).toEqual([{ type: 'failure', code: 'readme-worker-failed', name: 'Error', method: null, route: null, path: null }])
  })

  it('reports each attempt to start once, however many renders waited', async () => {
    const { readme, reports } = benchOf(join(temp.path, 'gone.mjs'))
    await Promise.all([readme.render('a', 'hello'), readme.render('b', 'hello')])
    await readme.render('c', 'hello')
    expect(reports).toHaveLength(2)
  })

  it('gives up when the worker cannot be created', async () => {
    expect(await benchOf('relative/module.js').readme.render('a', 'hello')).toEqual(GAVE_UP)
  })

  it('reports a worker that cannot be created', async () => {
    const { readme, reports } = benchOf('relative/module.js')
    await readme.render('a', 'hello')
    expect(reports).toHaveLength(1)
  })

  it('gives up when the module ends without serving', async () => {
    expect(await benchOf(SILENT_MODULE).readme.render('a', 'hello')).toEqual(GAVE_UP)
  })

  it('reports a module that ends without serving', async () => {
    const { readme, reports } = benchOf(SILENT_MODULE)
    await readme.render('a', 'hello')
    expect(reports).toHaveLength(1)
  })

  it('does not keep a failure to start', async () => {
    const { readme } = benchOf(SILENT_MODULE)
    await readme.render('a', 'hello')
    expect(readme.cached('a')).toBeNull()
  })

  it('renders at the next view once the module can start', async () => {
    const module = join(temp.path, 'worker.mjs')
    const { readme } = benchOf(module)
    await readme.render('a', 'hello')
    writeFileSync(module, `import ${JSON.stringify(STAND_IN_MODULE.href)}\n`)
    expect(await readme.render('a', 'hello')).toEqual(RENDERED)
  })

  it('bounds the wait for a turn', async () => {
    const on = bench()
    await spinning(on)
    void on.readme.render('a', 'hello')
    expect((await on.hand.armed(3)).ms).toBe(README_WAIT_MS)
  })

  it('is busy for a render that waits past its bound', async () => {
    const on = bench()
    await spinning(on)
    const waited = on.readme.render('a', 'hello')
    ;(await on.hand.armed(3)).fire()
    expect(await waited).toEqual(BUSY)
  })

  it('renders a README at a later view after it waited past its bound', async () => {
    const on = bench()
    const { deadline } = await spinning(on)
    const waited = on.readme.render('a', 'hello')
    ;(await on.hand.armed(3)).fire()
    await waited
    deadline.fire()
    expect(await on.readme.render('a', 'hello')).toEqual(RENDERED)
  })

  it('is busy at once when as many renders wait as may', async () => {
    const on = bench()
    await spinning(on)
    for (let index = 0; index < README_MOST_WAITING; index++) void on.readme.render(`waiting-${index}`, 'hello')
    expect(await on.readme.render('a', 'hello')).toEqual(BUSY)
  })

  it('lets a page join a render that waits when the queue is full', async () => {
    const on = bench()
    await spinning(on)
    const waiting = Array.from({ length: README_MOST_WAITING }, (_, index) => on.readme.render(`waiting-${index}`, 'hello'))
    expect(on.readme.render('waiting-0', 'hello')).toBe(waiting[0])
  })

  it('keeps as many READMEs as its bound holds', async () => {
    const { readme } = bench()
    await fill(readme, 0, 16)
    expect(readme.cached('fill-0')).not.toBeNull()
  })

  it('drops the README read longest ago once past its bound', async () => {
    const { readme } = bench()
    await fill(readme, 0, 16)
    readme.cached('fill-0')
    await fill(readme, 16, 17)
    expect(readme.cached('fill-1')).toBeNull()
  })

  it('keeps a README that was read while older ones are dropped', async () => {
    const { readme } = bench()
    await fill(readme, 0, 16)
    readme.cached('fill-0')
    await fill(readme, 16, 17)
    expect(readme.cached('fill-0')).not.toBeNull()
  })

  it('closes without a worker', async () => {
    expect(await bench().readme.close()).toBeUndefined()
  })

  it('answers the render its worker holds as busy when it closes', async () => {
    const on = bench()
    const { outcome } = await spinning(on)
    await on.readme.close()
    expect(await outcome).toEqual(BUSY)
  })

  it('answers a render that waits as busy when it closes', async () => {
    const { readme } = bench()
    const waited = readme.render('a', 'hello')
    await readme.close()
    expect(await waited).toEqual(BUSY)
  })
})

describe('joinReadme', () => {
  const docs = { base: '/acme/widgets', revision: 'main', directory: ['docs'] }

  it('writes HTML as it is', () => {
    expect(joinReadme(['<p>a</p>', '<hr>'], docs)).toBe('<p>a</p><hr>')
  })

  it('writes a link as the page of the file beside the README', () => {
    expect(joinReadme([{ target: 'guide.md', as: 'a', inner: 'Guide' }], docs)).toBe(
      '<a href="/acme/widgets/blob/main/docs/guide.md">Guide</a>'
    )
  })

  it('writes an image as the bytes of the file beside the README', () => {
    expect(joinReadme([{ target: 'logo.png', as: 'img', inner: 'Logo' }], docs)).toBe(
      '<img src="/acme/widgets/raw/main/docs/logo.png" alt="Logo">'
    )
  })

  it('resolves one answer at another revision and directory', () => {
    expect(
      joinReadme([{ target: 'logo.png', as: 'img', inner: 'Logo' }], { base: '/acme/widgets', revision: 'v1.0.0', directory: [] })
    ).toBe('<img src="/acme/widgets/raw/v1.0.0/logo.png" alt="Logo">')
  })

  it.each([
    ['a climb to the parent', '../logo.png', '/acme/widgets/raw/main/logo.png'],
    ['a path from the root', '/assets/logo.png', '/acme/widgets/raw/main/assets/logo.png'],
    ['empty and single-dot segments', './a/.//logo.png', '/acme/widgets/raw/main/docs/a/logo.png'],
    ['an escaped name', 'my%20logo.png', '/acme/widgets/raw/main/docs/my%20logo.png'],
    ['a name with a space', 'my logo.png', '/acme/widgets/raw/main/docs/my%20logo.png'],
    ['a malformed escape', '100%.png', '/acme/widgets/raw/main/docs/100%25.png'],
    ['a query and a fragment', 'logo.png?a=1&b=2#top', '/acme/widgets/raw/main/docs/logo.png?a=1&amp;b=2#top'],
    ['a fragment alone after the path', 'logo.png#top', '/acme/widgets/raw/main/docs/logo.png#top'],
  ])('resolves %s', (_name, target, address) => {
    expect(joinReadme([{ target, as: 'img', inner: '' }], docs)).toBe(`<img src="${address}" alt="">`)
  })

  it.each([
    ['in plain segments', '../../secret.md'],
    ['in escaped segments', '%2e%2e/%2e%2e/secret.md'],
    ['past an escaped slash', '..%2F..%2Fsecret.md'],
    ['from the root', '/../secret.md'],
  ])('writes a target that climbs above the root %s as its content alone', (_name, target) => {
    expect(joinReadme(['<p>', { target, as: 'a', inner: 'secret' }, '</p>'], docs)).toBe('<p>secret</p>')
  })
})
