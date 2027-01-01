import type { Root } from 'react-dom/client'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { DeletionForm } from './deletion-form'

/** The bodies the form sent. */
const sent: string[] = []

/** What the next request is answered with. */
let answer: { status: number; body: unknown } = { status: 204, body: null }

let container: HTMLElement
let root: Root

/**
 * Types a code and sends it.
 *
 * @param code - What the visitor pastes into the field
 */
async function deleteBy(code: string): Promise<void> {
  const input = container.querySelector('input') as HTMLInputElement
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setter?.call(input, code)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => {
    ;(container.querySelector('button[type="submit"]') as HTMLButtonElement).click()
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  sent.length = 0
  answer = { status: 204, body: null }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push(init.body as string)
      return new Response(answer.body === null ? null : stringify(answer.body), { status: answer.status })
    })
  )
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => root.render(createElement(DeletionForm)))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

describe('the deletion form', () => {
  it('sends the pasted code, trimmed', async () => {
    await deleteBy('  fb-a-b \n')
    expect(sent).toEqual(['{"schema":1,"code":"fb-a-b"}'])
  })

  it('says the report is deleted', async () => {
    await deleteBy('fb-a-b')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('The report is deleted.')
  })

  it('says when no report has the code', async () => {
    answer = { status: 404, body: { schema: 1, code: 'report-unknown', member: null } }
    await deleteBy('fb-a-b')
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      'No report has that code. It may already be deleted, or past the time reports are kept.'
    )
  })
})
