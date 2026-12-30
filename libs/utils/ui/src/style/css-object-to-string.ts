import type { Style } from './style.model'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * Reports whether a declaration value stays inside its own declaration once written into a rule:
 * no brace and no trailing backslash outside a string, no semicolon outside a string or parentheses,
 * and every string closed on the line it opened.
 *
 * @param value - The text written after the property name and its colon
 * @returns True when the value cannot end its declaration or its rule
 */
function staysInDeclaration(value: string): boolean {
  let quote = ''
  let depth = 0
  for (let i = 0; i < value.length; i++) {
    const char = value[i]
    if (quote) {
      if (char === '\n') return false
      if (char === '\\') i++
      else if (char === quote) quote = ''
    } else if (char === '\\') {
      if (i === value.length - 1) return false
      i++
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(') depth++
    else if (char === ')') depth--
    else if (char === '{' || char === '}' || (char === ';' && depth <= 0)) return false
  }
  return quote === ''
}

/**
 * Converts a CSS object into a CSS string suitable for inline styles or style sheets.
 * Automatically converts camelCase properties to kebab-case and skips properties whose value is
 * `undefined` or `null`, so a style can be built with conditional values.
 *
 * @param cssObj - The CSS object with property-value pairs
 * @returns A CSS string representation
 * @throws {Error} When a value is not a string or number, or could end its declaration or its rule,
 * as a value from untrusted input containing `}` or `;` could
 *
 * @example Converting style object to CSS
 * ```typescript
 * const styles = {
 *   backgroundColor: '#f0f0f0',
 *   fontSize: '14px',
 *   marginTop: '8px'
 * }
 *
 * cssObjectToString(styles)
 * // => 'background-color: #f0f0f0; font-size: 14px; margin-top: 8px; '
 * ```
 */
export function cssObjectToString(cssObj: Style): string {
  return entries(cssObj).reduce((prev, [property, value]: [string, unknown]) => {
    if (value === undefined || value === null) return prev
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw createError(`The value of "${property}" must be a string or a number.`)
    }
    const cssValue = value === '' ? `''` : `${value}`
    if (!staysInDeclaration(cssValue)) {
      throw createError(`The value of "${property}" could end its declaration: ${cssValue}`)
    }
    const kebabCaseProperty = property.replace(/([a-z0-9]|(?=[A-Z]))([A-Z])/g, '$1-$2').toLowerCase()
    return `${prev}${kebabCaseProperty}: ${cssValue}; `
  }, '')
}
