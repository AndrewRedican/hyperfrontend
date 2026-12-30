import type { ElementRefOrString, GetElementAsyncOptions } from './get-element-async'
import { getElementAsync } from './get-element-async'
import { onElementResize } from './on-element-resize'

/**
 * Synchronizes the size and viewport position of a target element with a source element.
 * Updates again whenever the source resizes, the page or any scrolling ancestor scrolls, or the window resizes.
 * The target is made `border-box` so its size matches the source's border box; give it `position: fixed`
 * yourself, since the position written is relative to the viewport.
 *
 * @param sourceElementRefOrString - The source element to copy dimensions from (element or selector)
 * @param targetElementRefOrString - The target element to apply dimensions to (element or selector)
 * @param options - Optional configuration for element retrieval and callbacks. onSuccess fires once, after both elements are found and the first sync has been applied, and receives the target element. onFail fires if either lookup times out.
 * @returns A cleanup function to stop synchronization
 *
 * @example Syncing overlay to video dimensions
 * ```typescript
 * // Sync an overlay to match a video player's dimensions
 * const stopSync = syncElementDimensions('#video-player', '#overlay', {
 *   onSuccess: (overlay) => overlay.classList.add('ready'),
 * })
 *
 * // Stop syncing when component unmounts
 * stopSync()
 * ```
 */
export function syncElementDimensions<S extends HTMLElement = HTMLElement, T extends HTMLElement = HTMLElement>(
  sourceElementRefOrString: ElementRefOrString<S>,
  targetElementRefOrString: ElementRefOrString<T>,
  options?: GetElementAsyncOptions
): () => void {
  let stopSyncing: (() => void) | undefined
  let stopFollowing: (() => void) | undefined

  /**
   * Copies dimensions and position from source to target element.
   *
   * @param sourceElement - The source element to read dimensions from
   * @param targetElement - The target element to apply dimensions to
   */
  function syncDimensions(sourceElement: HTMLElement, targetElement: HTMLElement): void {
    const rect = sourceElement.getBoundingClientRect()
    targetElement.style.width = `${rect.width}px`
    targetElement.style.height = `${rect.height}px`
    targetElement.style.top = `${rect.top}px`
    targetElement.style.left = `${rect.left}px`
    targetElement.style.boxSizing = 'border-box'
  }

  /**
   * Copies the source's box once, then again on every resize of the source and every scroll or resize of the page.
   *
   * @param sourceElement - The source element to observe
   * @param targetElement - The target element to update
   */
  function startSyncing(sourceElement: HTMLElement, targetElement: HTMLElement): void {
    const sync = () => syncDimensions(sourceElement, targetElement)
    sync()
    const stopObserving = onElementResize(sourceElement, sync)
    // how: scroll does not bubble, so a capturing listener on the window hears every scrolling ancestor.
    window.addEventListener('scroll', sync, { capture: true, passive: true })
    window.addEventListener('resize', sync)
    stopFollowing = () => {
      stopObserving()
      window.removeEventListener('scroll', sync, { capture: true })
      window.removeEventListener('resize', sync)
    }
  }

  /**
   * Called when the source element is found, initiates target element search.
   *
   * @param sourceElement - The HTML element whose dimensions will be used as the reference for synchronization
   */
  function onSourceElementFound(sourceElement: HTMLElement): void {
    const cancelGetTarget = getElementAsync(targetElementRefOrString, {
      ...options,
      onSuccess: (targetElement) => onTargetElementFound(sourceElement, targetElement),
      onFail: options?.onFail,
    })

    stopSyncing = () => {
      cancelGetTarget()
      if (stopFollowing) {
        stopFollowing()
      }
    }
  }

  /**
   * Called when both elements are found, starts the synchronization.
   *
   * @param sourceElement - The HTML element whose dimensions will be read and copied
   * @param targetElement - The HTML element that will receive the synchronized dimensions
   */
  function onTargetElementFound(sourceElement: HTMLElement, targetElement: HTMLElement): void {
    startSyncing(sourceElement, targetElement)
    if (options?.onSuccess) {
      options.onSuccess(targetElement)
    }
  }

  const cancelGetSource = getElementAsync(sourceElementRefOrString, {
    ...options,
    onSuccess: onSourceElementFound,
    onFail: options?.onFail,
  })

  return () => {
    if (stopSyncing) {
      stopSyncing()
    } else {
      cancelGetSource()
    }
  }
}
