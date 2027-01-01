import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const location = vi.hoisted(() => ({ pathname: '/docs/quick-start/' }))

vi.mock('next/navigation', () => ({ usePathname: () => location.pathname }))

let container: HTMLElement
let unmount: () => void

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
})

afterEach(() => {
  unmount()
  container.remove()
  document.body.replaceChildren()
})

/**
 * Renders the desktop sidebar as it opens on a page.
 *
 * @param pathname - The page the sidebar opens on
 * @returns The navigation column
 */
async function sidebarOn(pathname: string): Promise<HTMLElement> {
  location.pathname = pathname
  const { Sidebar } = await import('./sidebar')
  const root = createRoot(container)
  act(() => root.render(createElement(Sidebar)))
  unmount = () => act(() => root.unmount())
  return container.querySelector('nav') as HTMLElement
}

/**
 * Renders the drawer on a page and opens it.
 *
 * @param pathname - The page the drawer opens on
 * @returns The open drawer
 */
async function drawerOn(pathname: string): Promise<HTMLElement> {
  location.pathname = pathname
  const { MobileMenu } = await import('./mobile-menu')
  const root = createRoot(container)
  act(() => root.render(createElement(MobileMenu)))
  unmount = () => act(() => root.unmount())
  act(() => (container.querySelector('button[aria-label="Open menu"]') as HTMLButtonElement).click())
  return document.querySelector('nav[aria-label="Site menu"]') as HTMLElement
}

/**
 * The toggle a branch carries, by the name it announces.
 *
 * @param nav - The navigation to search
 * @param name - The toggle's accessible name
 * @returns The toggle, or null
 */
function toggle(nav: HTMLElement, name: string): HTMLButtonElement | null {
  return nav.querySelector(`button[aria-label="${name}"]`)
}

/**
 * The labels of the entries listed directly under a branch.
 *
 * @param nav - The navigation to search
 * @param listId - Id of the branch's list, as its toggle names it
 * @returns Each entry's text, in order
 */
function entriesUnder(nav: HTMLElement, listId: string): string[] {
  const list = nav.ownerDocument.getElementById(listId)
  return [...(list?.children ?? [])].map((item) => (item.querySelector('a, button')?.textContent ?? '').trim())
}

describe('Sidebar', () => {
  it('lists a product’s package overview first, named apart from the product', async () => {
    const nav = await sidebarOn('/docs/quick-start/')
    const listId = toggle(nav, 'Collapse Features')?.getAttribute('aria-controls') ?? ''

    expect(entriesUnder(nav, listId)).toEqual(['features package', 'Quick start', 'Core concepts', 'Security model'])
  })

  it('gives a row with a page two targets: the link, and a toggle beside it', async () => {
    const nav = await sidebarOn('/docs/quick-start/')
    const button = toggle(nav, 'Collapse Features') as HTMLButtonElement
    const link = button.parentElement?.querySelector('a')

    expect({ href: link?.getAttribute('href'), toggleInsideLink: link?.contains(button) }).toEqual({
      href: '/solutions/features',
      toggleInsideLink: false,
    })
  })

  it('collapses an open product on the first press, though the current page is inside it', async () => {
    const nav = await sidebarOn('/docs/quick-start/')
    const button = toggle(nav, 'Collapse Features') as HTMLButtonElement
    const listId = button.getAttribute('aria-controls') ?? ''
    act(() => button.click())

    expect({ expanded: button.getAttribute('aria-expanded'), list: document.getElementById(listId) }).toEqual({
      expanded: 'false',
      list: null,
    })
  })

  it('opens a closed branch and names its list', async () => {
    const nav = await sidebarOn('/docs/quick-start/')
    const button = toggle(nav, 'Expand Workspace') as HTMLButtonElement
    act(() => button.click())

    expect(entriesUnder(nav, button.getAttribute('aria-controls') ?? '')).toEqual(['workspace package'])
  })

  it('draws a folder without a page as one button that only expands', async () => {
    const nav = await sidebarOn('/docs/libraries/workspace/executors/build/')
    const folder = [...nav.querySelectorAll('button[aria-expanded]')].find((button) => button.textContent?.trim() === 'executors')

    expect({ label: folder?.getAttribute('aria-label'), links: folder?.querySelectorAll('a').length }).toEqual({ label: null, links: 0 })
  })

  it('marks the package overview as the current page when it is open', async () => {
    const nav = await sidebarOn('/docs/libraries/workspace/')

    expect(nav.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('workspace package')
  })
})

describe('MobileMenu', () => {
  it('lists a product’s package overview first in the drawer too', async () => {
    const nav = await drawerOn('/docs/quick-start/')
    const listId = toggle(nav, 'Collapse Features')?.getAttribute('aria-controls') ?? ''

    expect(entriesUnder(nav, listId)).toEqual(['features package', 'Quick start', 'Core concepts', 'Security model'])
  })

  it('ties each toggle to the list it shows', async () => {
    const nav = await drawerOn('/docs/quick-start/')
    const button = toggle(nav, 'Collapse Features') as HTMLButtonElement

    expect(document.getElementById(button.getAttribute('aria-controls') ?? '')?.tagName).toBe('UL')
  })
})
