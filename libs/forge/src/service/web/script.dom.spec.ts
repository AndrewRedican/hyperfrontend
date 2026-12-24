import type { MockFn } from '@hyperfrontend/testing'
import type { RepositoryRecord } from '../registry/documents'
import type { TreeEntry } from './git'
import type { Frame, Page } from './html'
import type { Look, Stance } from './prefs'
import { afterEach } from 'node:test'
import { Script } from 'node:vm'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { defineProperty } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { createDeferred, describe, expect, flushPromises, it, jest } from '@hyperfrontend/testing'
import { layout } from './html'
import { SCRIPT } from './script'
import { note } from './views/parts'
import { rowsView } from './views/rows'
import { stripView } from './views/strip'

// note: Midnight of 9 December 2026 in UTC, in milliseconds.
const NOW = 1796774400000

const COMMIT = 'c'.repeat(40)

const CLONE = 'https://forge.example/acme/widgets.git'

const FRAME: Frame = {
  site: { name: 'Acme' },
  origin: 'https://forge.example',
  sheet: '/-/assets/00000000000000aa/forge.css',
  script: '/-/assets/00000000000000bb/forge.js',
  icon: '/-/assets/00000000000000cc/icon.svg',
  mark: '<svg id="the-mark"/>',
}

const RECORD: RepositoryRecord = {
  schema: 1,
  id: 'r1',
  namespace: 'acme',
  name: 'widgets',
  visibility: 'public',
  defaultBranch: 'main',
  description: null,
  pushLimitBytes: 1048576,
  allowForcePush: false,
  mirror: null,
  createdAt: 0,
  createdBy: 'command',
  sizeBytes: null,
  sizeMeasuredAt: null,
}

// note: What the preview of `README.md` answers, as the fragment of a file's first lines is written.
const PEEKED = `<pre><code>The widgets of Acme.</code></pre>${note('Markdown · 120 B')}`

/** The parts of a response the script reads. */
interface Answer {
  /** Whether the status was a success. */
  readonly ok: boolean
  /** The status. */
  readonly status: number
  /** Reads the body. */
  readonly text: () => Promise<string>
}

/** A stand-in for `fetch` that answers an address. */
type Fetcher = (address: string) => Promise<Answer>

/**
 * Builds the entry of a file of 120 bytes.
 *
 * @param name - Its name.
 * @returns The entry as a listing is given it.
 */
function file(name: string): TreeEntry {
  return { mode: '100644', type: 'blob', id: 'b'.repeat(40), size: 120, name }
}

/**
 * Lists a directory of `acme/widgets` at `main`.
 *
 * @param path - The directory's segments, none for the root.
 * @param entries - What it holds.
 * @param stance - The stance the rows are written in.
 * @param whole - Whether the list is a page's own rather than a fragment.
 * @returns The rows as HTML.
 */
function rows(path: readonly string[], entries: readonly TreeEntry[], stance: Stance, whole: boolean): string {
  return rowsView({
    base: '/acme/widgets',
    revision: 'main',
    commit: COMMIT,
    path,
    entries,
    stance,
    touches: createMap(),
    sets: [],
    now: NOW,
    current: null,
    whole,
  })
}

/**
 * Writes the root of `acme/widgets` as its page does: the strip, with its panels and its address to copy, over a directory and a file.
 *
 * @param look - The scheme the reader chose.
 * @param stance - The stance the rows are written in.
 * @returns The whole document.
 */
function pageOf(look: Look = 'auto', stance: Stance = 'inspect'): string {
  const strip = stripView({
    names: { base: '/acme/widgets', namespace: 'acme', name: 'widgets' },
    record: RECORD,
    provenance: { kind: 'native', host: null, standing: 'steady', lastSuccessAt: null },
    latest: null,
    stance,
    here: '/acme/widgets',
    clone: CLONE,
    now: NOW,
  })
  const listed = rows([], [{ mode: '040000', type: 'tree', id: 'd'.repeat(40), size: null, name: 'src' }, file('README.md')], stance, true)
  const page: Page = { title: 'acme/widgets', body: `${strip}${listed}`, look, stance, caller: null, here: '/acme/widgets' }
  return layout(FRAME, page)
}

/**
 * Parses a document apart from the one shown.
 *
 * @param html - The document's HTML.
 * @returns Its root element.
 */
function parsed(html: string): HTMLElement {
  return new DOMParser().parseFromString(html, 'text/html').documentElement
}

/**
 * Shows a document in place of the one shown and runs the script on it, as a browser runs it once the page is parsed.
 *
 * @param html - The document's HTML.
 */
function show(html: string = pageOf()): void {
  document.replaceChild(document.importNode(parsed(html), true), document.documentElement)
  new Script(SCRIPT).runInThisContext()
}

/**
 * Finds the one element a selector names in the document shown.
 *
 * @param selector - A CSS selector.
 * @returns The element, or `null` for none.
 */
function the<T extends Element = HTMLElement>(selector: string): T {
  return document.querySelector(selector) as T
}

/**
 * Answers every load with the rows of `src` for a fold and the first lines of `README.md` for a preview.
 *
 * @returns The stand-in, for what it was asked.
 */
function answering(): MockFn<[string], Promise<Answer>> {
  const fetcher = jest.fn<[string], Promise<Answer>>((address) =>
    promiseResolve({
      ok: true,
      status: 200,
      text: () => promiseResolve(address.includes('/fold/') ? rows(['src'], [file('index.ts')], 'inspect', false) : PEEKED),
    })
  )
  jest.stubGlobal('fetch', fetcher)
  return fetcher
}

/**
 * Answers every load with what a test decides.
 *
 * @param fetcher - The stand-in for `fetch`.
 */
function answeringWith(fetcher: Fetcher): void {
  jest.stubGlobal('fetch', jest.fn(fetcher))
}

/**
 * Gives the navigator a clipboard that takes every text it is given.
 *
 * @returns Its `writeText`, for what it was given.
 */
function clipboard(): MockFn<[string], Promise<void>> {
  const writeText = jest.fn<[string], Promise<void>>(() => promiseResolve())
  defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return writeText
}

/**
 * Clicks an element as a pointer or a key does.
 *
 * @param target - The element clicked.
 * @returns `false` when a listener cancelled what the click would have done.
 */
function click(target: Element): boolean {
  return target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

/**
 * Presses a key with the focus on the page.
 *
 * @param key - The key's name.
 */
function press(key: string): void {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
}

/**
 * Moves a pointer onto an element or off it.
 *
 * @param target - The element.
 * @param type - `pointerenter` or `pointerleave`.
 * @param pointerType - What points: `mouse`, `pen` or `touch`.
 */
function point(target: Element, type: string, pointerType = 'mouse'): void {
  target.dispatchEvent(new PointerEvent(type, { pointerType }))
}

/**
 * Clicks a control and lets what it loads arrive.
 *
 * @param selector - The control's selector.
 * @returns Once the load has been shown.
 */
async function open(selector: string): Promise<void> {
  click(the(selector))
  await flushPromises()
}

afterEach(() => {
  jest.useRealTimers()
  jest.restoreAllMocks()
  delete (navigator as { clipboard?: unknown }).clipboard
})

describe('the script on a page', () => {
  describe('unfolding a directory', () => {
    it("puts a control before the directory's name that says it unfolds it", () => {
      answering()
      show()
      expect(the('.row.dir').firstElementChild?.outerHTML).toMatch(
        /^<button class="tool unfold" type="button" aria-label="Unfold src" aria-expanded="false">/
      )
    })

    it('marks the body as one whose rows fold', () => {
      answering()
      show()
      expect(document.body.classList.contains('folds')).toBe(true)
    })

    it("asks for the rows the directory's row points at, as the reader who is signed in", async () => {
      const fetcher = answering()
      show()
      await open('button.unfold')
      expect(fetcher).toHaveBeenCalledWith(`/acme/widgets/fold/${COMMIT}/src?at=main&as=inspect`, { credentials: 'same-origin' })
    })

    it('shows the rows of the directory under its row', async () => {
      answering()
      show()
      await open('button.unfold')
      expect(from(document.querySelectorAll('.row.dir > .held .name'), (name) => name.textContent)).toEqual(['index.ts'])
    })

    it('says it is open and offers to fold', async () => {
      answering()
      show()
      await open('button.unfold')
      expect([the('button.unfold').getAttribute('aria-expanded'), the('button.unfold').getAttribute('aria-label')]).toEqual([
        'true',
        'Fold src',
      ])
    })

    it('hides the rows on a second click', async () => {
      answering()
      show()
      await open('button.unfold')
      click(the('button.unfold'))
      expect(the('.row.dir > .held').hidden).toBe(true)
    })

    it('shows them again on a third click without asking for them again', async () => {
      const fetcher = answering()
      show()
      await open('button.unfold')
      click(the('button.unfold'))
      click(the('button.unfold'))
      expect([the('.row.dir > .held').hidden, fetcher.mock.calls.length]).toEqual([false, 1])
    })

    it('gives the rows it unfolds controls of their own', async () => {
      answering()
      show()
      await open('button.unfold')
      expect(the('.row.dir > .held .row.file button.peeker')?.getAttribute('aria-label')).toBe('Preview index.ts')
    })

    it('shows two placeholders while a load is slow', () => {
      jest.useFakeTimers()
      answeringWith(() => createDeferred<Answer>().promise)
      show()
      click(the('button.unfold'))
      jest.advanceTimersByTime(150)
      expect(document.querySelectorAll('.row.dir > .held > .wait').length).toBe(2)
    })

    it('says a directory that cannot be loaded could not be, and links to its page', async () => {
      answeringWith(() => promiseResolve({ ok: false, status: 503, text: () => promiseResolve('') }))
      show()
      await open('button.unfold')
      expect([the('.row.dir > .held > p.note').textContent, the<HTMLAnchorElement>('.row.dir > .held > p.note > a').href]).toEqual([
        'This could not be loaded. Open its page.',
        createURL('/acme/widgets/tree/main/src', location.href).href,
      ])
    })
  })

  describe('previewing a file in place', () => {
    it("puts a control in the row's meta that says it previews the file", () => {
      answering()
      show()
      expect(the('.row.file > .meta > button.peeker').getAttribute('aria-label')).toBe('Preview README.md')
    })

    it('puts the control at the end of a row that has no meta', () => {
      answering()
      show(pageOf('auto', 'read'))
      expect(the('.row.file').lastElementChild?.className).toBe('tool peeker')
    })

    it("asks for the file's preview at the commit the page pinned", async () => {
      const fetcher = answering()
      show()
      await open('button.peeker')
      expect(fetcher).toHaveBeenCalledWith(`/acme/widgets/peek/${COMMIT}/README.md`, { credentials: 'same-origin' })
    })

    it("shows the file's first lines under its row", async () => {
      answering()
      show()
      await open('button.peeker')
      expect(the('.row.file > .peek-in.held').innerHTML).toBe(PEEKED)
    })

    it('says it is open', async () => {
      answering()
      show()
      await open('button.peeker')
      expect(the('button.peeker').getAttribute('aria-expanded')).toBe('true')
    })

    it('hides the preview on a second click', async () => {
      answering()
      show()
      await open('button.peeker')
      click(the('button.peeker'))
      expect(the('.row.file > .peek-in.held').hidden).toBe(true)
    })
  })

  describe('previewing a file under a resting pointer', () => {
    it("floats the file's first lines under a mouse that rests on its name", async () => {
      jest.useFakeTimers()
      answering()
      show()
      point(the('.row.file .name'), 'pointerenter')
      jest.advanceTimersByTime(320)
      await flushPromises()
      expect(the('body > .peek').innerHTML).toBe(PEEKED)
    })

    it('floats nothing before the mouse has rested', () => {
      jest.useFakeTimers()
      answering()
      show()
      point(the('.row.file .name'), 'pointerenter')
      jest.advanceTimersByTime(319)
      expect(the('body > .peek')).toBeNull()
    })

    it('floats nothing for a finger', () => {
      jest.useFakeTimers()
      answering()
      show()
      point(the('.row.file .name'), 'pointerenter', 'touch')
      jest.advanceTimersByTime(320)
      expect(the('body > .peek')).toBeNull()
    })

    it('floats nothing for a mouse that leaves before it rests', () => {
      jest.useFakeTimers()
      answering()
      show()
      point(the('.row.file .name'), 'pointerenter')
      point(the('.row.file .name'), 'pointerleave')
      jest.advanceTimersByTime(320)
      expect(the('body > .peek')).toBeNull()
    })

    it('floats nothing over a preview already open in place', async () => {
      jest.useFakeTimers()
      answering()
      show()
      await open('button.peeker')
      point(the('.row.file .name'), 'pointerenter')
      jest.advanceTimersByTime(320)
      expect(the('body > .peek')).toBeNull()
    })

    it('takes the floating preview away when the mouse leaves', () => {
      jest.useFakeTimers()
      answering()
      show()
      point(the('.row.file .name'), 'pointerenter')
      jest.advanceTimersByTime(320)
      point(the('.row.file .name'), 'pointerleave')
      expect(the('body > .peek')).toBeNull()
    })

    it("takes the floating preview away when the row's control opens it in place", () => {
      jest.useFakeTimers()
      answering()
      show()
      point(the('.row.file .name'), 'pointerenter')
      jest.advanceTimersByTime(320)
      click(the('button.peeker'))
      expect(the('body > .peek')).toBeNull()
    })
  })

  describe('the switch of the scheme', () => {
    it('puts the document in the next scheme', () => {
      show(pageOf('auto'))
      click(the('a.look'))
      expect(document.documentElement.getAttribute('data-look')).toBe('light')
    })

    it('goes round from dark to automatic', () => {
      show(pageOf('dark'))
      click(the('a.look'))
      expect(document.documentElement.getAttribute('data-look')).toBe('auto')
    })

    it('stays on the page', () => {
      show(pageOf('auto'))
      expect(click(the('a.look'))).toBe(false)
    })

    it('keeps the scheme in the cookie the route without the script sets', () => {
      show(pageOf('light'))
      click(the('a.look'))
      expect(document.cookie).toContain('forge-look=dark')
    })

    it.each([
      ['auto', 'light'],
      ['light', 'dark'],
      ['dark', 'auto'],
    ] as const)('reads, once switched from %s, as the page written in %s does', (before, after) => {
      show(pageOf(before))
      click(the('a.look'))
      const written = parsed(pageOf(after)).querySelector('a.look') as HTMLAnchorElement
      const shown = the<HTMLAnchorElement>('a.look')
      expect([shown.href, shown.title, shown.getAttribute('aria-label')]).toEqual([
        createURL(written.getAttribute('href') as string, location.href).href,
        written.title,
        written.getAttribute('aria-label'),
      ])
    })
  })

  describe('copying', () => {
    it('puts a control after the text that can be copied', () => {
      clipboard()
      show()
      expect(the('[data-copy] + button.copy').getAttribute('aria-label')).toBe('Copy')
    })

    it('puts no control there without a clipboard', () => {
      show()
      expect(the('button.copy')).toBeNull()
    })

    it('writes the text to the clipboard', () => {
      const writeText = clipboard()
      show()
      click(the('button.copy'))
      expect(writeText).toHaveBeenCalledWith(CLONE)
    })

    it('says it copied', async () => {
      clipboard()
      show()
      await open('button.copy')
      expect([the('button.copy').classList.contains('done'), the('button.copy').getAttribute('aria-label')]).toEqual([true, 'Copied'])
    })

    it('offers to copy again a while later', async () => {
      jest.useFakeTimers()
      clipboard()
      show()
      await open('button.copy')
      jest.advanceTimersByTime(1600)
      expect([the('button.copy').classList.contains('done'), the('button.copy').getAttribute('aria-label')]).toEqual([false, 'Copy'])
    })
  })

  describe('closing the panels', () => {
    it('closes an open panel on a click elsewhere', () => {
      show()
      the<HTMLDetailsElement>('details.pop').open = true
      click(the('main'))
      expect(the<HTMLDetailsElement>('details.pop').open).toBe(false)
    })

    it('leaves an open panel open on a click inside it', () => {
      show()
      the<HTMLDetailsElement>('details.pop').open = true
      click(the('details.pop .pop-body p'))
      expect(the<HTMLDetailsElement>('details.pop').open).toBe(true)
    })

    it('closes the panel of the origin when the panel of the clone is clicked', () => {
      show()
      the<HTMLDetailsElement>('details.origin').open = true
      click(the('details.pop .pop-body p'))
      expect(the<HTMLDetailsElement>('details.origin').open).toBe(false)
    })

    it('closes every open panel on Escape', () => {
      show()
      the<HTMLDetailsElement>('details.pop').open = true
      the<HTMLDetailsElement>('details.origin').open = true
      press('Escape')
      expect(from(document.querySelectorAll('details[open]'))).toEqual([])
    })

    it('leaves them open on another key', () => {
      show()
      the<HTMLDetailsElement>('details.pop').open = true
      press('Enter')
      expect(the<HTMLDetailsElement>('details.pop').open).toBe(true)
    })

    it('takes a floating preview away on Escape', () => {
      jest.useFakeTimers()
      answering()
      show()
      point(the('.row.file .name'), 'pointerenter')
      jest.advanceTimersByTime(320)
      press('Escape')
      expect(the('body > .peek')).toBeNull()
    })

    it('leaves a preview open in place on Escape', async () => {
      answering()
      show()
      await open('button.peeker')
      press('Escape')
      expect(the('.row.file > .peek-in.held').hidden).toBe(false)
    })
  })
})
