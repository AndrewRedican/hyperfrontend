import type { Mock } from '@hyperfrontend/testing'
import { afterEach, beforeEach } from 'node:test'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { setupAudio } from './setup-audio'

describe('setupAudio', () => {
  let mockElement: HTMLElement
  let audioContextInstance: {
    createBufferSource: Mock
    createGain: Mock
    destination: object
  }

  beforeEach(() => {
    mockElement = document.createElement('button')
    document.body.appendChild(mockElement)

    audioContextInstance = {
      createBufferSource: jest.fn(),
      createGain: jest.fn(),
      destination: {},
    }

    globalThis.AudioContext = jest.fn().mockImplementation(() => audioContextInstance) as unknown as typeof AudioContext
  })

  afterEach(() => {
    document.body.innerHTML = ''
    jest.clearAllMocks()
  })

  it('sets up audio with click event', async () => {
    const audioPromise = setupAudio(mockElement)

    jest.advanceTimersByTime(100)

    mockElement.click()

    const audioContext = await audioPromise
    expect(audioContext).toBe(audioContextInstance)
  })

  it('sets up audio when a tap ends', async () => {
    const audioPromise = setupAudio(mockElement)

    jest.advanceTimersByTime(100)

    mockElement.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true }))

    const audioContext = await audioPromise
    expect(audioContext).toBe(audioContextInstance)
  })

  it('does not start audio when a touch only begins, which browsers do not count as a gesture', () => {
    void setupAudio(mockElement)
    jest.advanceTimersByTime(100)

    mockElement.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true }))

    expect(globalThis.AudioContext).not.toHaveBeenCalled()
  })

  it('handles webkit AudioContext', async () => {
    delete (globalThis as unknown as { AudioContext?: unknown }).AudioContext
    ;(globalThis as unknown as { webkitAudioContext?: unknown }).webkitAudioContext = jest
      .fn()
      .mockImplementation(() => audioContextInstance)

    const audioPromise = setupAudio(mockElement)

    jest.advanceTimersByTime(100)

    mockElement.click()

    const audioContext = await audioPromise
    expect(audioContext).toBeDefined()

    delete (globalThis as unknown as { webkitAudioContext?: unknown }).webkitAudioContext

    globalThis.AudioContext = jest.fn().mockImplementation(() => audioContextInstance) as unknown as typeof AudioContext
  })

  it('rejects when element is not found', async () => {
    const promise = setupAudio('#nonexistent')

    jest.advanceTimersByTime(10001)

    await expect(promise).rejects.toThrow('Element with selector "#nonexistent" not found.')
  })

  it('resumes a context the browser started suspended', async () => {
    const resume = jest.fn(() => Promise.resolve())
    Object.assign(audioContextInstance, { state: 'suspended', resume })
    const audioPromise = setupAudio(mockElement)
    jest.advanceTimersByTime(100)
    mockElement.click()
    await audioPromise

    expect(resume).toHaveBeenCalledTimes(1)
  })

  it('still resolves when resuming the context is refused', async () => {
    Object.assign(audioContextInstance, { state: 'suspended', resume: jest.fn(() => Promise.reject(new Error('not allowed'))) })
    const audioPromise = setupAudio(mockElement)
    jest.advanceTimersByTime(100)
    mockElement.click()

    await expect(audioPromise).resolves.toBe(audioContextInstance)
  })

  it('rejects when the browser has no Web Audio API', async () => {
    delete (globalThis as unknown as { AudioContext?: unknown }).AudioContext
    const audioPromise = setupAudio(mockElement)
    jest.advanceTimersByTime(100)
    mockElement.click()

    await expect(audioPromise).rejects.toThrow('This browser has no Web Audio API.')
  })

  it('rejects at once for a signal that is already aborted', async () => {
    await expect(setupAudio(mockElement, { signal: AbortSignal.abort(new Error('gone')) })).rejects.toThrow('gone')
  })

  it('rejects with the abort reason and stops listening when aborted after the element is found', async () => {
    const controller = new AbortController()
    const audioPromise = setupAudio(mockElement, { signal: controller.signal })
    jest.advanceTimersByTime(100)
    controller.abort(new Error('unmounted'))
    mockElement.click()

    await expect(audioPromise).rejects.toThrow('unmounted')
  })

  it('creates no context for a click after the wait was aborted', async () => {
    const controller = new AbortController()
    const audioPromise = setupAudio(mockElement, { signal: controller.signal })
    jest.advanceTimersByTime(100)
    controller.abort(new Error('unmounted'))
    mockElement.click()
    await audioPromise.catch(() => void 0)

    expect(globalThis.AudioContext).not.toHaveBeenCalled()
  })

  it('stops looking for the element when aborted before it appears', async () => {
    const controller = new AbortController()
    const audioPromise = setupAudio('#late', { signal: controller.signal })
    controller.abort(new Error('unmounted'))
    const late = document.createElement('button')
    late.id = 'late'
    document.body.appendChild(late)
    jest.advanceTimersByTime(200)
    late.click()
    await audioPromise.catch(() => void 0)

    expect(globalThis.AudioContext).not.toHaveBeenCalled()
  })
})
