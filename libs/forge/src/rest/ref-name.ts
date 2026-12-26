/* lint-disable workspace/lib-require-jsdoc-example */

// note: What Git's rule for the name of a ref refuses in a tag beside a control character and a space: one of `~^:?*[\`, two dots, `@{`,
// note: two slashes, a slash at either end or a dot at the end, and a part that starts with a dot or ends in `.lock`.
const REFUSED = /[~^:?*[\\]|\.\.|@\{|\/\/|^\/|\/$|\.$|(?:^|\/)\.|\.lock(?:\/|$)/

// note: The highest code Git counts as a control character or a space, and the one control character above it.
const LAST_UNPRINTED = 0x20
const DELETE = 0x7f

// note: The code units of a surrogate pair: a high one, 0xD800 to 0xDBFF, then a low one, 0xDC00 to 0xDFFF.
const FIRST_HIGH_SURROGATE = 0xd800
const FIRST_LOW_SURROGATE = 0xdc00
const LAST_LOW_SURROGATE = 0xdfff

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
 * Tells whether a text holds half a surrogate pair: a high surrogate with no low one after it, or a low one with no high one before it.
 * Such a text has no UTF-8 form, so Git holds no ref of that name and no address can carry it.
 *
 * @param text - The tag's name.
 * @returns Whether one is in it.
 */
function hasLoneSurrogate(text: string): boolean {
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at)
    if (code >= FIRST_LOW_SURROGATE && code <= LAST_LOW_SURROGATE) return true
    if (code >= FIRST_HIGH_SURROGATE && code < FIRST_LOW_SURROGATE) {
      const next = text.charCodeAt(at + 1)
      if (!(next >= FIRST_LOW_SURROGATE && next <= LAST_LOW_SURROGATE)) return true
      at += 1
    }
  }
  return false
}

/**
 * Tells whether a text is a tag Git could hold, by its rule for the name of a ref (`git check-ref-format`), below `refs/tags/`, and one
 * an address can carry: a text with half a surrogate pair is none.
 *
 * @param tag - The tag's name, without `refs/tags/`.
 * @returns Whether Git takes it as a tag's name.
 */
export function isTagName(tag: string): boolean {
  return tag !== '' && !hasUnprinted(tag) && !hasLoneSurrogate(tag) && !REFUSED.test(tag)
}
