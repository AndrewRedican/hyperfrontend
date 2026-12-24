/* lint-disable workspace/lib-require-jsdoc-example */

// note: What Git's rule for the name of a ref refuses in a tag beside a control character and a space: one of `~^:?*[\`, two dots, `@{`,
// note: two slashes, a slash at either end or a dot at the end, and a part that starts with a dot or ends in `.lock`.
const REFUSED = /[~^:?*[\\]|\.\.|@\{|\/\/|^\/|\/$|\.$|(?:^|\/)\.|\.lock(?:\/|$)/

// note: The highest code Git counts as a control character or a space, and the one control character above it.
const LAST_UNPRINTED = 0x20
const DELETE = 0x7f

/**
 * Tells whether a text holds a character Git refuses in a ref's name for being unprinted: a control character or a space.
 *
 * @param text - The tag's name.
 * @returns Whether one is in it.
 */
function hasUnprinted(text: string): boolean {
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at)
    if (code <= LAST_UNPRINTED || code === DELETE) return true
  }
  return false
}

/**
 * Tells whether a text is a tag Git could hold, by its rule for the name of a ref (`git check-ref-format`), below `refs/tags/`.
 *
 * @param tag - The tag's name, without `refs/tags/`.
 * @returns Whether Git takes it as a tag's name.
 */
export function isTagName(tag: string): boolean {
  return tag !== '' && !hasUnprinted(tag) && !REFUSED.test(tag)
}
