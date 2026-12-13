import type { PagesForge } from '../__test-utils__/pages'
import type { PageGit, TreeEntry } from './git'
import type { ReadmeOutcome, ReadmeRenderer } from './readme'
import type { PendingReadme, ReadmePlanDeps } from './readme-plan'
import { after, before } from 'node:test'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startPages } from '../__test-utils__/pages'
import { STAND_IN, STAND_IN_MODULE } from '../__test-utils__/readme-worker'
import { planReadme, README_MARKDOWN_BYTES, README_TEXT_BYTES, settleReadme } from './readme-plan'

const PLACE = { base: '/acme/widgets', revision: 'main', directory: ['docs'] }
const RENDERED: ReadmeOutcome = { kind: 'rendered', parts: ['<p>', { target: 'guide.md', as: 'a', inner: 'Guide' }, '</p>'], html: false }
const GAVE_UP_LINE = 'This README could not be rendered, so it is shown as text.'

/** What a plan is made with, and what it read. */
interface Bench {
  /** The blobs read, each as its id and the most bytes asked for. */
  readonly read: string[]
  /** The Git calls and the renderer. */
  readonly deps: ReadmePlanDeps
}

/**
 * Writes a directory's entry for a file.
 *
 * @param name - What the directory calls it.
 * @param size - Its size in bytes.
 * @param mode - Its mode; a regular file's when omitted.
 * @returns The entry.
 */
function file(name: string, size = 8, mode = '100644'): TreeEntry {
  return { mode, type: 'blob', id: `id-of-${name}`, size, name }
}

/**
 * Builds a renderer that keeps and renders what a spec says.
 *
 * @param parts - What differs from a renderer of an instance with a worker that keeps nothing and is busy.
 * @returns What a plan asks for kept renders and new ones.
 */
function renderer(parts: Partial<ReadmeRenderer> = {}): ReadmeRenderer {
  return { enabled: true, cached: () => null, render: () => promiseResolve({ kind: 'busy' }), close: () => promiseResolve(), ...parts }
}

/**
 * Builds what a plan is made with: Git calls that answer one text for every blob, and a renderer.
 *
 * @param readme - The renderer.
 * @param source - The text of every blob.
 * @returns The parts, and the blobs read.
 */
function bench(readme: ReadmeRenderer = renderer(), source = 'Widgets <2>'): Bench {
  const read: string[] = []
  const git = {
    blob: (id: string, most: number) => {
      read.push(`${id}:${most}`)
      return promiseResolve({ bytes: Buffer.from(source), truncated: false })
    },
  } as unknown as PageGit
  return { read, deps: { git, readme } }
}

describe('planReadme', () => {
  it('plans nothing for a directory without a README', async () => {
    expect(await planReadme(bench().deps, [file('guide.md')], PLACE)).toBeNull()
  })

  it.each([
    [['README.txt', 'readme'], 'readme'],
    [['readme', 'README.markdown'], 'README.markdown'],
    [['README.markdown', 'ReadMe.MD'], 'ReadMe.MD'],
    [['notes.txt', 'README.txt'], 'README.txt'],
  ])('takes of %j the name looked for first, whatever its case', async (names, taken) => {
    expect(
      (
        await planReadme(
          bench().deps,
          names.map((name) => file(name)),
          PLACE
        )
      )?.name
    ).toBe(taken)
  })

  it('takes no symbolic link for a README', async () => {
    expect(await planReadme(bench().deps, [file('README.md', 8, '120000')], PLACE)).toBeNull()
  })

  it('takes no directory for a README', async () => {
    expect(await planReadme(bench().deps, [{ mode: '040000', type: 'tree', id: 't1', size: null, name: 'README' }], PLACE)).toBeNull()
  })

  it('names a README past the largest shown, with a link to its page', async () => {
    const plan = await planReadme(bench().deps, [file('README.md', README_TEXT_BYTES + 1)], { ...PLACE, directory: ['my docs'] })
    expect(plan).toEqual({
      name: 'README.md',
      line: '<a href="/acme/widgets/blob/main/my%20docs/README.md"><code>README.md</code></a> is too large to show here (524289 bytes)',
      body: '',
    })
  })

  it('reads nothing of a README past the largest shown', async () => {
    const { read, deps } = bench()
    await planReadme(deps, [file('README.md', README_TEXT_BYTES + 1)], PLACE)
    expect(read).toEqual([])
  })

  it('shows a plain README as text, without a line', async () => {
    expect(await planReadme(bench().deps, [file('README')], PLACE)).toEqual({
      name: 'README',
      line: null,
      body: '<pre>Widgets &lt;2&gt;</pre>',
    })
  })

  it('reads a README up to the largest shown', async () => {
    const { read, deps } = bench()
    await planReadme(deps, [file('README')], PLACE)
    expect(read).toEqual([`id-of-README:${README_TEXT_BYTES}`])
  })

  it('shows Markdown as text, without a line, on an instance without a render worker', async () => {
    expect(await planReadme(bench(renderer({ enabled: false })).deps, [file('README.md')], PLACE)).toEqual({
      name: 'README.md',
      line: null,
      body: '<pre>Widgets &lt;2&gt;</pre>',
    })
  })

  it('shows Markdown past the largest rendered as text, and says so', async () => {
    expect(await planReadme(bench().deps, [file('README.md', README_MARKDOWN_BYTES + 1)], PLACE)).toEqual({
      name: 'README.md',
      line: 'This README is over 64 KiB, so it is shown as text.',
      body: '<pre>Widgets &lt;2&gt;</pre>',
    })
  })

  it('asks the renderer for nothing kept of Markdown past the largest rendered', async () => {
    const cached = jest.fn(() => null)
    await planReadme(bench(renderer({ cached })).deps, [file('README.md', README_MARKDOWN_BYTES + 1)], PLACE)
    expect(cached).not.toHaveBeenCalled()
  })

  it('leaves Markdown of the largest size rendered, read, for the renderer', async () => {
    expect(await planReadme(bench().deps, [file('README.md', README_MARKDOWN_BYTES)], PLACE)).toEqual({
      name: 'README.md',
      blob: 'id-of-README.md',
      source: 'Widgets <2>',
      place: PLACE,
    })
  })

  it('shows Markdown the renderer keeps where it is viewed', async () => {
    expect(await planReadme(bench(renderer({ cached: () => RENDERED })).deps, [file('README.md')], PLACE)).toEqual({
      name: 'README.md',
      line: null,
      body: '<p><a href="/acme/widgets/blob/main/docs/guide.md">Guide</a></p>',
    })
  })

  it('reads nothing of Markdown the renderer keeps', async () => {
    const { read, deps } = bench(renderer({ cached: () => RENDERED }))
    await planReadme(deps, [file('README.md')], PLACE)
    expect(read).toEqual([])
  })

  it('asks the renderer by the blob id', async () => {
    const cached = jest.fn(() => null)
    await planReadme(bench(renderer({ cached })).deps, [file('README.md')], PLACE)
    expect(cached).toHaveBeenCalledWith('id-of-README.md')
  })

  it('says a kept README held HTML', async () => {
    const plan = await planReadme(bench(renderer({ cached: () => ({ ...RENDERED, html: true }) })).deps, [file('README.md')], PLACE)
    expect(plan).toMatchObject({ line: 'This file holds HTML, which is not shown.' })
  })

  it('shows Markdown the renderer gave up on as text, without another render', async () => {
    expect(await planReadme(bench(renderer({ cached: () => ({ kind: 'gave-up' }) })).deps, [file('README.md')], PLACE)).toEqual({
      name: 'README.md',
      line: GAVE_UP_LINE,
      body: '<pre>Widgets &lt;2&gt;</pre>',
    })
  })
})

describe('settleReadme', () => {
  const pending: PendingReadme = { name: 'README.md', blob: 'b1', source: 'Widgets <2>', place: PLACE }

  it('settles nothing for a directory without a README', async () => {
    expect(await settleReadme(renderer(), null)).toBeNull()
  })

  it('answers a README that waits for no render as it was planned', async () => {
    const plan = { name: 'README', line: null, body: '<pre>Widgets</pre>' }
    expect(await settleReadme(renderer(), plan)).toBe(plan)
  })

  it('asks for the render by the blob id, with the Markdown', async () => {
    const render = jest.fn(() => promiseResolve(RENDERED))
    await settleReadme(renderer({ render }), pending)
    expect(render).toHaveBeenCalledWith('b1', 'Widgets <2>')
  })

  it('shows a rendered README where it is viewed', async () => {
    expect(await settleReadme(renderer({ render: () => promiseResolve(RENDERED) }), pending)).toEqual({
      name: 'README.md',
      line: null,
      body: '<p><a href="/acme/widgets/blob/main/docs/guide.md">Guide</a></p>',
    })
  })

  it('says a rendered README held HTML', async () => {
    const view = await settleReadme(renderer({ render: () => promiseResolve({ ...RENDERED, html: true }) }), pending)
    expect(view?.line).toBe('This file holds HTML, which is not shown.')
  })

  it('shows a README the renderer gave up on as text, and says so', async () => {
    expect(await settleReadme(renderer({ render: () => promiseResolve({ kind: 'gave-up' }) }), pending)).toEqual({
      name: 'README.md',
      line: GAVE_UP_LINE,
      body: '<pre>Widgets &lt;2&gt;</pre>',
    })
  })

  it('shows a README as text while the renderer is busy, and says to reload', async () => {
    expect(await settleReadme(renderer(), pending)).toEqual({
      name: 'README.md',
      line: 'The README renderer is busy, so this README is shown as text; reload the page to render it.',
      body: '<pre>Widgets &lt;2&gt;</pre>',
    })
  })
})

describe('the README of a directory on an instance with a render worker', () => {
  const temp = useTempDir({ scope: 'all' })
  let pages: PagesForge

  /**
   * Asks for a directory's page.
   *
   * @param path - The revision and the directory.
   * @returns The page's HTML.
   */
  const tree = async (path: string): Promise<string> => (await pages.forge.send('GET', `/acme/public/tree/${path}`)).body

  before(async () => {
    pages = await startPages(
      temp.path,
      {
        extra: {
          'thrown/README.md': STAND_IN.throw,
          'memory/README.md': STAND_IN.allocate,
          'long/README.md': `${STAND_IN.fill}${README_MARKDOWN_BYTES}`.padEnd(README_MARKDOWN_BYTES + 1, ' '),
          'largest/README.md': 'x'.repeat(README_TEXT_BYTES + 1),
        },
      },
      { options: { readmeWorker: STAND_IN_MODULE } }
    )
  })

  after(async () => {
    await pages.forge.stop()
  })

  it('renders Markdown, a link beside it written as the address of the file at the revision', async () => {
    expect(await tree('main/docs')).toContain('<a href="/acme/public/blob/main/docs/guide.md">Guide</a>')
  })

  it('writes a picture beside it as the address of its bytes at the revision', async () => {
    expect(await tree('main/docs')).toContain('<img src="/acme/public/raw/main/docs/logo.png" alt="Logo">')
  })

  it('writes the same README at a branch whose name holds a slash', async () => {
    expect(await tree('feature/pages/docs')).toContain('<a href="/acme/public/blob/feature/pages/docs/guide.md">Guide</a>')
  })

  it('writes a kept README where it is viewed', async () => {
    await tree('main/docs')
    expect(await tree('v1.0.0/docs')).toContain('<a href="/acme/public/blob/v1.0.0/docs/guide.md">Guide</a>')
  })

  it('writes a link above the root of the repository as its text alone', async () => {
    expect(await tree('main/docs')).not.toContain('outside.md')
  })

  it('shows no HTML of a README, and says so', async () => {
    const page = await tree('main/docs')
    expect([page.includes('<p class="note">This file holds HTML, which is not shown.</p>'), page.includes('<script>')]).toEqual([
      true,
      false,
    ])
  })

  it('shows a plain README as text', async () => {
    expect(await tree('main/notes')).toContain('<section class="readme"><h2>README</h2><pre>Plain &lt;notes&gt;\n</pre></section>')
  })

  it('shows a README its parser throws on as text, and says so', async () => {
    expect(await tree('extra/thrown')).toContain(`<p class="note">${GAVE_UP_LINE}</p><pre>${STAND_IN.throw}</pre>`)
  })

  it('shows a README that takes the worker past its memory as text, and says so', async () => {
    expect(await tree('extra/memory')).toContain(`<p class="note">${GAVE_UP_LINE}</p><pre>${STAND_IN.allocate}</pre>`)
  })

  it('renders the next README after one took the worker past its memory', async () => {
    await tree('extra/memory')
    expect(await tree('main/docs')).toContain('<a href="/acme/public/blob/main/docs/guide.md">Guide</a>')
  })

  it('shows Markdown past the largest rendered as text, and says so', async () => {
    expect(await tree('extra/long')).toContain('<p class="note">This README is over 64 KiB, so it is shown as text.</p><pre>fill:65536')
  })

  it('names a README past the largest shown, with a link to its page', async () => {
    expect(await tree('extra/largest')).toContain(
      '<p class="note"><a href="/acme/public/blob/extra/largest/README.md"><code>README.md</code></a> is too large to show here (524289 bytes)</p></section>'
    )
  })
})

describe('the README of a directory on an instance whose render worker cannot start', () => {
  const temp = useTempDir()

  it('is shown as text, and says so', async () => {
    const pages = await startPages(temp.path, {}, { options: { readmeWorker: temp.resolve('no-such-module.mjs') } })
    const answer = await pages.forge.send('GET', '/acme/public/tree/main/docs')
    await pages.forge.stop()
    expect(answer.body).toContain(`<p class="note">${GAVE_UP_LINE}</p><pre>{`)
  })

  it('is reported once as a failure of the worker', async () => {
    const pages = await startPages(temp.path, {}, { options: { readmeWorker: temp.resolve('no-such-module.mjs') } })
    await pages.forge.send('GET', '/acme/public/tree/main/docs')
    await pages.forge.stop()
    expect(pages.forge.written.filter((line) => line.includes('readme-worker-failed'))).toHaveLength(1)
  })
})
