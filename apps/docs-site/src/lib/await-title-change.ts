/**
 * Waits for a client-side navigation's title. The App Router changes the path
 * before it applies the new page's metadata, so a page view sent the moment
 * the path changes would carry the previous page's title.
 */
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'

/**
 * How long to wait for a new title before giving up and reporting the one on
 * screen, in milliseconds. The title arrives with the new page's payload, so
 * on a slow connection it can trail the path by seconds; a view left before
 * then is not reported, which is the same as a page that never rendered.
 */
export const TITLE_WAIT_MS = 5000

/**
 * Calls `done` once `document.title` is set to something other than
 * `previous`, or after `timeoutMs` when it never is (two pages may share a
 * title). An empty title does not count: the router may clear the old one
 * before it writes the new one.
 *
 * @param doc - The document to watch.
 * @param previous - The title of the page navigated away from.
 * @param done - Called exactly once, unless cancelled first.
 * @param timeoutMs - The longest wait.
 * @returns A function that cancels the wait without calling `done`.
 * @example
 * ```ts
 * const cancel = awaitTitleChange(document, lastTitle, () => trackPageView(referrer))
 * ```
 */
export function awaitTitleChange(doc: Document, previous: string, done: () => void, timeoutMs: number = TITLE_WAIT_MS): () => void {
  let settled = false
  const finish = (): void => {
    if (settled) {
      return
    }
    settled = true
    observer.disconnect()
    clearTimeout(timer)
    done()
  }
  const observer = new MutationObserver(() => {
    if (doc.title !== previous && doc.title !== '') {
      finish()
    }
  })
  observer.observe(doc.head, { subtree: true, childList: true, characterData: true })
  const timer = setTimeout(finish, timeoutMs)
  return () => {
    settled = true
    observer.disconnect()
    clearTimeout(timer)
  }
}
