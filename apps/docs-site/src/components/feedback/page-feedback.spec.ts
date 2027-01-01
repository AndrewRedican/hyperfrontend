import type { Root } from 'react-dom/client'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { DocumentShell } from '../document/document-shell'
import { PageFeedback } from './page-feedback'
import { SiteFeedback } from './site-feedback'

/** The path the mocked router reports. */
let pathname = '/docs/libraries/server/'

vi.mock('next/navigation', () => ({ usePathname: () => pathname }))

/** Every request the page sent, as its address and parsed body. */
const sent: { url: string; body: unknown }[] = []

/** What the next request is answered with. */
let answer = { status: 201, body: { schema: 1 } as unknown }

let container: HTMLElement
let root: Root

/**
 * Renders an element into the test container.
 *
 * @param element - The component under test, as an element
 */
function render(element: ReturnType<typeof createElement>): void {
  act(() => root.render(element))
}

/**
 * Clicks a control and lets the request it starts settle.
 *
 * @param element - A button or a box to tick
 */
async function click(element: Element | null | undefined): Promise<void> {
  await act(async () => {
    ;(element as HTMLElement).click()
  })
}

/**
 * Types into a field the way React hears it.
 *
 * @param field - A text box or a text area
 * @param value - What to type
 */
function type(field: Element | null, value: string): void {
  const input = field as HTMLInputElement | HTMLTextAreaElement
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set
  act(() => {
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

/**
 * The first element whose text is exactly the given text.
 *
 * @param selector - Elements to look among
 * @param text - Its whole visible text, trimmed
 * @returns The element, or undefined
 */
function byText(selector: string, text: string): Element | undefined {
  return [...document.querySelectorAll(selector)].find((element) => element.textContent?.trim() === text)
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // why: jsdom draws no top layer; these specs need only the dialog's open state and its close event
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  pathname = '/docs/libraries/server/'
  sent.length = 0
  answer = { status: 201, body: { schema: 1 } }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(init.body as string) })
      return new Response(answer.body === null ? null : stringify(answer.body), { status: answer.status })
    })
  )
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe('a page’s feedback', () => {
  it('asks how useful the page was with five named stars', () => {
    render(createElement(PageFeedback))
    expect([...container.querySelectorAll('[role="group"] button')].map((button) => button.getAttribute('aria-label'))).toEqual([
      'Rate this page 1 out of 5',
      'Rate this page 2 out of 5',
      'Rate this page 3 out of 5',
      'Rate this page 4 out of 5',
      'Rate this page 5 out of 5',
    ])
  })

  it('names its stars’ group by the question', () => {
    render(createElement(PageFeedback))
    const group = container.querySelector('[role="group"]')
    expect(document.getElementById(group?.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Was this page useful?')
  })

  it('draws nothing on a page the service does not take', () => {
    pathname = '/privacy/'
    render(createElement(PageFeedback))
    expect(container.innerHTML).toBe('')
  })

  it('sends the page’s usefulness, named by its canonical path', async () => {
    render(createElement(PageFeedback))
    await click(container.querySelector('[aria-label="Rate this page 4 out of 5"]'))
    expect(sent).toEqual([
      {
        url: 'https://feedback.hyperfrontend.dev/v1/ratings',
        body: { schema: 1, question: 'usefulness', surface: '/docs/libraries/server', stars: 4 },
      },
    ])
  })

  it('thanks the visitor in place of the stars once the rating is taken', async () => {
    render(createElement(PageFeedback))
    await click(container.querySelector('[aria-label="Rate this page 4 out of 5"]'))
    expect({
      stars: container.querySelectorAll('[role="group"]').length,
      status: container.querySelector('[role="status"]')?.textContent,
    }).toEqual({
      stars: 0,
      status: 'Thanks for rating this page.',
    })
  })

  it('keeps the stars and says so when the rating could not be sent', async () => {
    answer = { status: 502, body: null }
    render(createElement(PageFeedback))
    await click(container.querySelector('[aria-label="Rate this page 2 out of 5"]'))
    expect({
      stars: container.querySelectorAll('[role="group"]').length,
      status: container.querySelector('[role="status"]')?.textContent,
    }).toEqual({
      stars: 1,
      status: 'Your rating could not be sent. Try again in a moment.',
    })
  })

  it('starts afresh on the next page, so a rating never carries over', async () => {
    render(createElement(PageFeedback))
    await click(container.querySelector('[aria-label="Rate this page 5 out of 5"]'))
    pathname = '/docs/libraries/logging/'
    render(createElement(PageFeedback))
    expect(container.querySelectorAll('[role="group"] button')).toHaveLength(5)
  })
})

describe('a report about a page', () => {
  it('reveals no form until the visitor chooses to report', () => {
    render(createElement(PageFeedback))
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('opens the form in a modal dialog', async () => {
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    expect((document.querySelector('dialog') as HTMLDialogElement).open).toBe(true)
  })

  it('asks for no address until the visitor wants a reply', async () => {
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    const before = document.querySelectorAll('input[type="email"]').length
    await click(document.querySelector('input[type="checkbox"]'))
    expect({ before, after: document.querySelectorAll('input[type="email"]').length }).toEqual({ before: 0, after: 1 })
  })

  it('starts with the reply unticked', async () => {
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    expect((document.querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false)
  })

  it('sends the report about the page, with no address', async () => {
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    type(document.querySelector('textarea'), 'Step 3 fails.')
    await click(byText('button', 'Send'))
    expect(sent).toEqual([
      {
        url: 'https://feedback.hyperfrontend.dev/v1/reports',
        body: { schema: 1, kind: 'problem', surface: '/docs/libraries/server', text: 'Step 3 fails.' },
      },
    ])
  })

  it('sends the address only when the visitor asked for a reply', async () => {
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    type(document.querySelector('textarea'), 'Step 3 fails.')
    await click(document.querySelector('input[type="checkbox"]'))
    type(document.querySelector('input[type="email"]'), 'reader@example.org')
    await click(byText('button', 'Send'))
    expect(sent[0]?.body).toMatchObject({ contact: 'reader@example.org' })
  })

  it('shows the deletion code once the report is taken', async () => {
    answer = { status: 201, body: { schema: 1, reference: 'fb-a', deletionCode: 'fb-a-secret' } }
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    type(document.querySelector('textarea'), 'Step 3 fails.')
    await click(byText('button', 'Send'))
    expect(document.querySelector('dialog code')?.textContent).toBe('fb-a-secret')
  })

  it('keeps the text and carries it to the GitHub issue when the report could not be sent', async () => {
    answer = { status: 503, body: null }
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    type(document.querySelector('textarea'), 'Step 3 fails.')
    await click(byText('button', 'Send'))
    const issue = decodeURIComponent((document.querySelector('dialog a[href^="https://github.com"]') as HTMLAnchorElement).href)
    expect({ kept: (document.querySelector('textarea') as HTMLTextAreaElement).value, carried: issue.includes('Step 3 fails.') }).toEqual({
      kept: 'Step 3 fails.',
      carried: true,
    })
  })

  it('asks for the address to be checked when the service refuses it', async () => {
    answer = { status: 400, body: { schema: 1, code: 'member-invalid', member: 'contact' } }
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    type(document.querySelector('textarea'), 'Step 3 fails.')
    await click(document.querySelector('input[type="checkbox"]'))
    type(document.querySelector('input[type="email"]'), 'reader@')
    await click(byText('button', 'Send'))
    expect(document.querySelector('dialog [role="status"]')?.textContent).toBe('Check the email address, or untick “I’d like a reply”.')
  })

  it('keeps the draft when the dialog is closed and opened again', async () => {
    render(createElement(PageFeedback))
    await click(byText('button', 'Report a problem'))
    type(document.querySelector('textarea'), 'Half a thought')
    await click(byText('button', 'Cancel'))
    await click(byText('button', 'Report a problem'))
    expect((document.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Half a thought')
  })
})

describe('the website’s feedback', () => {
  it('rates the website with no page named', async () => {
    render(createElement(SiteFeedback))
    await click(container.querySelector('[aria-label="Rate this website 5 out of 5"]'))
    expect(sent).toEqual([
      { url: 'https://feedback.hyperfrontend.dev/v1/ratings', body: { schema: 1, question: 'satisfaction', stars: 5 } },
    ])
  })

  it('opens a suggestion about the website with no page named', async () => {
    render(createElement(SiteFeedback))
    await click(byText('button', 'Suggest an improvement'))
    type(document.querySelector('textarea'), 'A dark logo would help.')
    await click(byText('button', 'Send'))
    expect(sent[0]?.body).toEqual({ schema: 1, kind: 'suggestion', text: 'A dark logo would help.' })
  })
})

describe('a document’s companion', () => {
  it('carries the page’s feedback even when it has nothing else to show', () => {
    render(createElement(DocumentShell, null, createElement('p', null, 'Body')))
    expect(byText('aside p', 'Was this page useful?')).toBeDefined()
  })
})
