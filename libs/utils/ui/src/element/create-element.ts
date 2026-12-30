import type { Style } from '../style'
import type { HtmlTagName } from './html.model'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { assign } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { nonEmptyStrings, uniqueStrings } from '@hyperfrontend/list-utils'

/**
 * Configuration options for creating an HTML element.
 */
export type ElementConfig = {
  /** Inline styles to apply to the element */
  inlineStyle?: Style
  /** Single class name to add */
  className?: string
  /** Multiple class names to add */
  classNames?: string[]
}

/**
 * Utility methods and properties for manipulating a created HTML element.
 */
export type ElementMethods<T extends HTMLElement> = {
  /** Appends a child element */
  addChild: (target: HTMLElement | ElementMethods<HTMLElement>) => void
  /** Attaches this element to a parent */
  attachTo: (target: HTMLElement | ElementMethods<HTMLElement>) => void
  /** Makes the element visible, fading its opacity in over the optional duration in milliseconds */
  show: (duration?: number) => void
  /** Fades the element out over the optional duration in milliseconds, then hides it from clicks and assistive technology while it keeps its place in the layout */
  hide: (duration?: number) => void
  /** Removes a child element */
  removeChild: (child: HTMLElement | ElementMethods<HTMLElement>) => void
  /** Detaches this element from its parent */
  detachFromParent: () => void
  /** Reference to the underlying DOM element */
  ref: T
  /** Whether `show` was called more recently than `hide`; false until the first `show` */
  visible: boolean
}

/**
 * Creates an HTML element with configuration and provides utility methods for manipulation.
 * Supports inline styles, class names, and common DOM operations.
 *
 * @param tagName - The HTML tag name to create
 * @param config - Optional configuration for the element including styles and class names
 * @returns An ElementMethods object with helper methods and a reference to the created element
 *
 * @example Creating element with configuration
 * ```typescript
 * const card = createElement('div', {
 *   className: 'card',
 *   classNames: ['shadow', 'rounded'],
 *   inlineStyle: { padding: '16px', margin: '8px' }
 * })
 *
 * const title = createElement('h2')
 * title.ref.textContent = 'Card Title'
 *
 * card.addChild(title)
 * card.attachTo(document.body)
 * card.show(300) // Fade in over 300ms
 * ```
 */
export function createElement<T extends HTMLElement>(tagName: HtmlTagName, config?: ElementConfig): ElementMethods<T> {
  const element = document.createElement(tagName) as T
  if (config?.inlineStyle) {
    assign(element.style, config.inlineStyle)
  }
  const classList: string[] = []
  if (config?.classNames && isArray(config.classNames)) {
    classList.push(...config.classNames)
  }
  if (config?.className) {
    classList.push(config.className)
  }
  element.classList.add(...nonEmptyStrings(uniqueStrings(classList)))

  let isVisible = false

  const addChild = (child: HTMLElement | ElementMethods<HTMLElement>) => {
    if (!child) return
    /* node:coverage ignore next 1 */
    const childElement = 'ref' in child ? child.ref : child
    if (childElement.parentNode !== element) {
      element.appendChild(childElement)
    }
  }

  const attachTo = (parent: HTMLElement | ElementMethods<HTMLElement>) => {
    if (!parent) return
    /* node:coverage ignore next 1 */
    const parentElement = 'ref' in parent ? parent.ref : parent
    if (element.parentNode !== parentElement) {
      parentElement.appendChild(element)
    }
  }

  const show = (duration?: number) => {
    element.style.transition = duration ? `opacity ${duration}ms, visibility 0s` : 'none'
    element.style.visibility = 'visible'
    element.style.opacity = '1'
    isVisible = true
  }

  const hide = (duration?: number) => {
    // how: visibility switches only once the fade has finished, so the element stays visible while it fades.
    element.style.transition = duration ? `opacity ${duration}ms, visibility 0s ${duration}ms` : 'none'
    element.style.visibility = 'hidden'
    element.style.opacity = '0'
    isVisible = false
  }

  const removeChild = (child: HTMLElement | ElementMethods<HTMLElement>) => {
    if (!child) return
    /* node:coverage ignore next 1 */
    const childElement = 'ref' in child ? child.ref : child
    if (childElement.parentNode === element) {
      element.removeChild(childElement)
    }
  }

  const detachFromParent = () => {
    element.remove()
  }

  return {
    get addChild() {
      return addChild
    },
    get attachTo() {
      return attachTo
    },
    get show() {
      return show
    },
    get hide() {
      return hide
    },
    get removeChild() {
      return removeChild
    },
    get detachFromParent() {
      return detachFromParent
    },
    get ref() {
      return element
    },
    get visible() {
      return isVisible
    },
  }
}
