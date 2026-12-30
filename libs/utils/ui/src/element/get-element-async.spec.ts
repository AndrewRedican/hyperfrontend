import { afterEach, beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { getElementAsync } from './get-element-async'

describe('getElementAsync', () => {
  const originalQuerySelector = document.querySelector
  const mockQuerySelector = jest.fn()

  beforeEach(() => {
    document.querySelector = mockQuerySelector
  })

  afterEach(() => {
    document.querySelector = originalQuerySelector
    mockQuerySelector.mockReset()
  })

  it('calls onSuccess with the element when the element is found', (done) => {
    const mockElement = document.createElement('div')
    mockQuerySelector.mockReturnValue(mockElement)

    getElementAsync('.my-element', {
      onSuccess: (element) => {
        expect(element).toBe(mockElement)
        done()
      },
      onFail: () => {
        done(new Error('onFail should not be called'))
      },
    })

    jest.runAllTimers()
  })

  it('calls onFail with null when the element is not found', () => {
    const onSuccess = jest.fn()
    const onFail = jest.fn()
    mockQuerySelector.mockReturnValue(null)

    getElementAsync('.my-element', { onSuccess, onFail })

    jest.advanceTimersByTime(11000)
    expect({ onSuccess: onSuccess.mock.calls, onFail: onFail.mock.calls }).toEqual({ onSuccess: [], onFail: [[null]] })
  })

  it('uses default parameters when not provided', (done) => {
    const mockElement = document.createElement('div')
    mockQuerySelector.mockReturnValue(mockElement)

    getElementAsync('.my-element', {
      onSuccess: (element) => {
        expect(element).toBe(mockElement)
        done()
      },
    })

    jest.runAllTimers()
  })

  it('accepts an element reference instead of a query selector', (done) => {
    const mockElement = document.createElement('div')

    getElementAsync(mockElement, {
      onSuccess: (element) => {
        expect(element).toBe(mockElement)
        done()
      },
      onFail: () => {
        done(new Error('onFail should not be called'))
      },
    })

    jest.runAllTimers()
  })

  it('handles errors in querySelector', () => {
    const onSuccess = jest.fn()
    const onFail = jest.fn()
    mockQuerySelector.mockImplementation(() => {
      throw new Error('querySelector error')
    })

    getElementAsync('.my-element', { onSuccess, onFail })

    jest.advanceTimersByTime(11000)

    expect({ onSuccess: onSuccess.mock.calls, onFail: onFail.mock.calls }).toEqual({ onSuccess: [], onFail: [[null]] })
  })

  it('cancels the operation when cancel function is called', () => {
    expect.assertions(1)

    const mockElement = document.createElement('div')
    mockQuerySelector.mockReturnValue(mockElement)

    const onSuccess = jest.fn()
    const onFail = jest.fn()

    const cancel = getElementAsync('.my-element', {
      onSuccess,
      onFail,
    })

    cancel()
    jest.runAllTimers()

    jest.advanceTimersByTime(100)

    expect({ onSuccess: onSuccess.mock.calls, onFail: onFail.mock.calls }).toEqual({ onSuccess: [], onFail: [] })
  })

  it('calls a throwing onSuccess exactly once and stops polling', () => {
    const mockElement = document.createElement('div')
    mockQuerySelector.mockReturnValue(mockElement)
    const onSuccess = jest.fn(() => {
      throw new Error('onSuccess failed')
    })

    getElementAsync('.my-element', { duration: 1000, interval: 100, onSuccess })

    // why: the callback throws out of the timer, so the first tick is advanced inside a guard that keeps the error for the assertion.
    let firstTickError: unknown
    try {
      jest.advanceTimersByTime(100)
    } catch (error) {
      firstTickError = error
    }
    jest.advanceTimersByTime(2000)

    expect({ firstTickError, onSuccessCalls: onSuccess.mock.calls.length }).toEqual({
      firstTickError: expect.objectContaining({ message: expect.stringContaining('onSuccess failed') }),
      onSuccessCalls: 1,
    })
  })

  it('handles invocation with undefined callbacks', () => {
    const mockElement = document.createElement('div')
    mockQuerySelector.mockReturnValue(mockElement)

    const cancel = getElementAsync('.my-element', {})

    expect(() => {
      jest.runAllTimers()
      cancel()
    }).not.toThrow()
  })

  it('reports an element that is already in the document without waiting a whole interval', () => {
    const mockElement = document.createElement('div')
    mockQuerySelector.mockReturnValue(mockElement)
    const onSuccess = jest.fn()

    getElementAsync('.my-element', { interval: 1000, onSuccess })
    jest.advanceTimersByTime(1)

    expect(onSuccess.mock.calls).toEqual([[mockElement]])
  })
})
