import type { ReactElement } from 'react'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({ usePathname: () => '/docs/libraries/server/' }))

let container: HTMLElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.resetModules()
  vi.stubEnv('NEXT_PUBLIC_FEEDBACK_ORIGIN', '')
  container = document.createElement('div')
  document.body.append(container)
})

afterEach(() => {
  container.remove()
  vi.unstubAllEnvs()
})

/**
 * Renders an element, its component loaded after feedback was switched off.
 *
 * @param element - A feedback component, or a shell around a paragraph
 * @returns What it drew
 */
function drawn(element: ReactElement): string {
  const root = createRoot(container)
  act(() => root.render(element))
  const html = container.innerHTML
  act(() => root.unmount())
  return html
}

describe('a build with feedback switched off', () => {
  it('draws no page feedback', async () => {
    const { PageFeedback } = await import('./page-feedback')
    expect(drawn(createElement(PageFeedback))).toBe('')
  })

  it('draws no website rating', async () => {
    const { SiteFeedback } = await import('./site-feedback')
    expect(drawn(createElement(SiteFeedback))).toBe('')
  })

  it('leaves a document with nothing else in its companion without one', async () => {
    const { DocumentShell } = await import('../document/document-shell')
    expect(drawn(createElement(DocumentShell, null, createElement('p', null, 'Body')))).toBe('<p>Body</p>')
  })
})
