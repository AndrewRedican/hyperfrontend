import type { ElementRefOrString } from '../element'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { getElementAsync } from '../element'

/** The prefixed constructor older Safari versions expose instead of `AudioContext`. */
interface WebkitAudioGlobal {
  /** Safari's prefixed `AudioContext` constructor */
  webkitAudioContext?: typeof AudioContext
}

/**
 * Options for waiting on the gesture that starts audio.
 */
export interface SetupAudioOptions {
  /** Abandons the wait: the listeners come off and the promise rejects with the signal's reason */
  signal?: AbortSignal
}

/**
 * Creates an AudioContext on the user's first click or tap on a given element.
 * Browsers start audio only in response to a user gesture, so the context is created inside one
 * and resumed there if the browser still starts it suspended.
 *
 * @param target - Either an HTMLElement reference or a CSS selector string for the target element
 * @param options - Optional settings, such as a signal that abandons the wait
 * @returns A promise that resolves to an AudioContext once the user interacts with the element
 * @throws {Error} When the target element is not found, or the browser has no Web Audio API
 *
 * @example Setting up AudioContext on user interaction
 * ```typescript
 * const playButton = document.getElementById('play-button')
 * const audioContext = await setupAudio(playButton)
 *
 * // Audio context is now ready after user clicked the button
 * const oscillator = audioContext.createOscillator()
 * oscillator.connect(audioContext.destination)
 * oscillator.start()
 * ```
 *
 * @example Abandoning the wait when a widget unmounts
 * ```typescript
 * const controller = new AbortController()
 * setupAudio('#play', { signal: controller.signal }).then(startMusic, () => {})
 *
 * // later, in the widget's teardown
 * controller.abort()
 * ```
 */
export async function setupAudio(target: ElementRefOrString, options?: SetupAudioOptions): Promise<AudioContext> {
  return createPromise((resolve, reject) => {
    const signal = options?.signal
    if (signal?.aborted) {
      reject(signal.reason)
      return
    }

    let element: HTMLElement | undefined

    const detach = () => {
      element?.removeEventListener('click', start)
      element?.removeEventListener('touchend', start)
      signal?.removeEventListener('abort', abort)
    }

    // ref: https://html.spec.whatwg.org/multipage/interaction.html#activation-triggering-input-event — touchend and click grant activation, touchstart does not.
    const start = () => {
      detach()
      const AudioContextClass = globalThis.AudioContext ?? (globalThis as WebkitAudioGlobal).webkitAudioContext
      if (!AudioContextClass) {
        reject(createError('This browser has no Web Audio API.'))
        return
      }
      const audioContext = new AudioContextClass()
      if (audioContext.state === 'suspended') {
        // why: resuming inside the gesture is what unlocks audio where creating the context alone does not.
        audioContext.resume().catch(() => void 0)
      }
      resolve(audioContext)
    }

    const cancelLookup = getElementAsync(target, {
      onSuccess: (found) => {
        element = found
        found.addEventListener('click', start)
        found.addEventListener('touchend', start)
      },
      onFail: () => {
        detach()
        reject(createError(`Element with selector "${target}" not found.`))
      },
    })

    const abort = () => {
      cancelLookup()
      detach()
      reject((signal as AbortSignal).reason)
    }
    signal?.addEventListener('abort', abort)
  })
}
