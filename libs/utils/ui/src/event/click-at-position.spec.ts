import type { TMouseEvent } from './click-at-position'
import { afterEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { clickAtPosition } from './click-at-position'

describe('clickAtPosition', () => {
  afterEach(() => {
    delete (document as { elementFromPoint?: unknown }).elementFromPoint
    document.body.innerHTML = ''
  })

  it('dispatches a bubbling mousedown MouseEvent at the given page coordinates', () => {
    const listener = jest.fn()
    document.addEventListener('mousedown', listener)
    clickAtPosition(5, 7)
    document.removeEventListener('mousedown', listener)

    const event = listener.mock.calls[0][0] as TMouseEvent
    expect({ isMouseEvent: event instanceof MouseEvent, bubbles: event.bubbles, clientX: event.clientX, clientY: event.clientY }).toEqual({
      isMouseEvent: true,
      bubbles: true,
      clientX: 5,
      clientY: 7,
    })
  })

  it('targets the element under the point, so a click-outside check sees where it landed', () => {
    const button = document.createElement('button')
    document.body.appendChild(button)
    Object.defineProperty(document, 'elementFromPoint', { value: () => button, configurable: true })
    const listener = jest.fn()
    document.addEventListener('mousedown', listener)
    clickAtPosition(5, 7)
    document.removeEventListener('mousedown', listener)

    expect((listener.mock.calls[0][0] as Event).target).toBe(button)
  })

  it('targets the document when nothing is under the point', () => {
    Object.defineProperty(document, 'elementFromPoint', { value: () => null, configurable: true })
    const listener = jest.fn()
    document.addEventListener('mousedown', listener)
    clickAtPosition(5, 7)
    document.removeEventListener('mousedown', listener)

    expect((listener.mock.calls[0][0] as Event).target).toBe(document)
  })
})
