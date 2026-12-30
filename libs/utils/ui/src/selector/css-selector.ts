import type { HtmlTagName } from '../element'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'

/** A CSS identifier that needs no escaping, per CSS Syntax Level 3. */
const CSS_IDENTIFIER = /^(?:--|-?[_a-zA-Z\u00A0-\uFFFF])[\w\u00A0-\uFFFF-]*$/

/**
 * Validates that a name can be written in a selector as a CSS identifier without escaping.
 * It starts with a letter, an underscore, a non-ASCII character, a hyphen followed by one of those,
 * or two hyphens, and continues with letters, digits, underscores, hyphens or non-ASCII characters.
 *
 * @param arg - The CSS name to validate
 * @param argName - The name of the argument (used in error messages)
 * @throws {Error} When the CSS name format is invalid
 *
 * @example Validating CSS name format
 * ```typescript
 * validateCssName('my-class', 'className') // passes
 * validateCssName('123invalid', 'className') // throws Error
 * ```
 */
export function validateCssName(arg: string, argName: string): void {
  if (!CSS_IDENTIFIER.test(arg)) {
    throw createError(`Invalid ${argName} name format.`)
  }
}

/**
 * Validates that a string argument is not undefined, null, or empty.
 *
 * @param arg - The string to validate
 * @param argName - The name of the argument (used in error messages)
 * @throws {Error} When the string is undefined, null, or empty
 *
 * @example Validating string arguments
 * ```typescript
 * validateStringArgument('valid', 'name') // passes
 * validateStringArgument('', 'name') // throws Error
 * validateStringArgument('   ', 'name') // throws Error (whitespace only)
 * ```
 */
export function validateStringArgument(arg: string, argName: string): void {
  if (typeof arg !== 'string' || !arg.trim()) {
    throw createError(`${argName} cannot be undefined, null, or empty.`)
  }
}

/**
 * Validates that an ID selector follows CSS naming conventions.
 *
 * @param id - The ID to validate
 * @throws {Error} When the ID format is invalid or empty
 *
 * @example Validating ID selector
 * ```typescript
 * validateIdSelector('main-header') // passes
 * validateIdSelector('') // throws Error
 * ```
 */
export function validateIdSelector(id: string): void {
  const label = 'Id'
  validateStringArgument(id, label)
  validateCssName(id, label)
}

/**
 * Validates that a class name follows CSS naming conventions.
 *
 * @param className - The class name to validate
 * @throws {Error} When the class name format is invalid or empty
 *
 * @example Validating class selector
 * ```typescript
 * validateClassSelector('btn-primary') // passes
 * validateClassSelector('1invalid') // throws Error
 * ```
 */
export function validateClassSelector(className: string): void {
  const label = 'Class'
  validateStringArgument(className, label)
  validateCssName(className, label)
}

/**
 * Validates that an attribute name can be written in a selector as a CSS identifier without escaping,
 * so it cannot close the brackets around it or add a selector of its own.
 *
 * @param attribute - The attribute name to validate
 * @throws {Error} When the attribute name format is invalid or empty
 *
 * @example Validating attribute selector
 * ```typescript
 * validateAttributeSelector('data-testid') // passes
 * validateAttributeSelector('attr=value') // throws Error
 * validateAttributeSelector('x],a[y') // throws Error
 * ```
 */
export function validateAttributeSelector(attribute: string): void {
  const label = 'Attribute'
  validateStringArgument(attribute, label)
  if (!CSS_IDENTIFIER.test(attribute)) {
    throw createError(`Invalid ${label} name format.`)
  }
}

/**
 * Escapes a value for use inside a quoted CSS attribute selector.
 *
 * @param value - The raw attribute value
 * @returns The value with backslashes, double quotes and line breaks escaped
 */
function escapeAttributeValue(value: string): string {
  // how: a raw line break ends a CSS string, so line breaks are written as code point escapes.
  return value.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\a ').replaceAll('\r', '\\d ').replaceAll('\f', '\\c ')
}

/**
 * Builder class for constructing CSS selectors with a fluent API.
 *
 * @example Building CSS selector with fluent API
 * ```typescript
 * const selector = new CssSelector('div')
 *   .class('container')
 *   .id('main')
 * selector.toString() // => 'div.container#main'
 * ```
 */
export class CssSelector {
  private selector: string

  /**
   * Starts a selector from a base, usually a tag name or the universal `*`.
   *
   * The base is taken as written, neither validated nor escaped, so it may already be a
   * complete selector that the builder methods then extend.
   *
   * @param selector - The initial selector text
   */
  constructor(selector: string) {
    this.selector = selector
  }

  /**
   * Converts the selector builder to its string representation.
   * This method returns the complete CSS selector that has been built.
   *
   * @returns The complete CSS selector string that can be used in querySelector or CSS stylesheets
   * @throws {Error} When the selector is empty or not defined
   */
  public readonly toString = (): string => {
    if (!this.selector) {
      throw createError('CssSelector is empty.')
    }
    return this.selector
  }

  /**
   * Appends an ID selector to the current selector.
   *
   * @param id - The ID to append
   * @returns The CssSelector instance for method chaining
   * @throws {Error} When the ID format is invalid
   */
  public readonly id = (id: string): CssSelector => {
    validateIdSelector(id)
    this.selector += `#${id}`
    return this
  }

  /**
   * Appends a class selector to the current selector.
   *
   * @param className - The class name to append
   * @returns The CssSelector instance for method chaining
   * @throws {Error} When the class name format is invalid
   */
  public readonly class = (className: string): CssSelector => {
    validateClassSelector(className)
    this.selector += `.${className}`
    return this
  }

  /**
   * Appends an attribute selector to the current selector.
   *
   * Backslashes and double quotes in the value are escaped, so any value produces a selector
   * the DOM accepts. An empty string matches an empty attribute rather than mere presence.
   *
   * @param attribute - The attribute name to select
   * @param value - Optional attribute value to match
   * @returns The CssSelector instance for method chaining
   * @throws {Error} When the attribute name format is invalid
   */
  public readonly attribute = (attribute: string, value?: string): CssSelector => {
    validateAttributeSelector(attribute)
    if (value !== undefined) {
      this.selector += `[${attribute}="${escapeAttributeValue(value)}"]`
    } else {
      this.selector += `[${attribute}]`
    }
    return this
  }

  /**
   * Creates a descendant selector (space combinator) with this selector as the parent.
   *
   * @param childSelector - The selector that will be a descendant of this selector
   * @returns The CssSelector instance for method chaining
   */
  public readonly parentOf = (childSelector: CssSelector): CssSelector => {
    this.selector += ` ${childSelector.toString()}`
    return this
  }

  /**
   * Creates a child selector (> combinator) with this selector as the child.
   *
   * @param parentSelector - The selector that will be the direct parent of this selector
   * @returns The CssSelector instance for method chaining
   */
  public readonly childOf = (parentSelector: CssSelector): CssSelector => {
    this.selector = `${parentSelector.toString()} > ${this.selector}`
    return this
  }

  /**
   * Appends the :first-child pseudo-class to the selector.
   *
   * @returns The CssSelector instance for method chaining
   */
  public readonly first = (): CssSelector => {
    this.selector += `:first-child`
    return this
  }

  /**
   * Appends the :last-child pseudo-class to the selector.
   *
   * @returns The CssSelector instance for method chaining
   */
  public readonly last = (): CssSelector => {
    this.selector += `:last-child`
    return this
  }

  /**
   * Appends the :nth-child() pseudo-class to the selector.
   *
   * @param n - The child index (1-based)
   * @returns The CssSelector instance for method chaining
   */
  public readonly nth = (n: number): CssSelector => {
    this.selector += `:nth-child(${n})`
    return this
  }

  /**
   * Appends the :hover pseudo-class to the selector.
   *
   * @returns The CssSelector instance for method chaining
   */
  public readonly hover = (): CssSelector => {
    this.selector += `:hover`
    return this
  }

  /**
   * Appends the :active pseudo-class to the selector.
   *
   * @returns The CssSelector instance for method chaining
   */
  public readonly active = (): CssSelector => {
    this.selector += `:active`
    return this
  }

  /**
   * Appends the :focus pseudo-class to the selector.
   *
   * @returns The CssSelector instance for method chaining
   */
  public readonly focus = (): CssSelector => {
    this.selector += `:focus`
    return this
  }

  /**
   * Creates an adjacent sibling selector (+ combinator).
   *
   * @param siblingSelector - The selector for the next sibling element
   * @returns The CssSelector instance for method chaining
   */
  public readonly nextSibling = (siblingSelector: CssSelector): CssSelector => {
    this.selector += ` + ${siblingSelector.toString()}`
    return this
  }

  /**
   * Creates a general sibling selector (~ combinator).
   *
   * @param siblingSelector - The selector for following sibling elements
   * @returns The CssSelector instance for method chaining
   */
  public readonly followingSiblings = (siblingSelector: CssSelector): CssSelector => {
    this.selector += ` ~ ${siblingSelector.toString()}`
    return this
  }

  /**
   * Appends a generic pseudo-class or pseudo-element to the selector.
   *
   * @param pseudo - The pseudo-class or pseudo-element (with or without leading colon)
   * @returns The CssSelector instance for method chaining
   */
  public readonly pseudo = (pseudo: string): CssSelector => {
    this.selector += pseudo.startsWith(':') ? pseudo : `:${pseudo}`
    return this
  }
}

/**
 * Creates a new empty CSS selector builder.
 *
 * @returns A new CssSelector instance
 *
 * @example Creating empty selector
 * ```typescript
 * const selector = select().class('active').id('panel')
 * selector.toString() // => '.active#panel'
 * ```
 */
export function select(): CssSelector {
  return new CssSelector('')
}

/**
 * Creates a CSS selector builder initialized with the given selector string.
 *
 * @param selector - The initial CSS selector string
 * @returns A new CssSelector instance
 *
 * @example Creating selector from string
 * ```typescript
 * const selector = selectBy('article').class('featured')
 * selector.toString() // => 'article.featured'
 * ```
 */
export function selectBy(selector: string): CssSelector {
  return new CssSelector(selector)
}

/**
 * Creates a CSS selector builder for a specific HTML element tag name.
 *
 * @param tagName - The HTML tag name to select
 * @returns A new CssSelector instance
 *
 * @example Selecting by element tag
 * ```typescript
 * const selector = selectByElement('button').class('primary')
 * selector.toString() // => 'button.primary'
 * ```
 */
export function selectByElement(tagName: HtmlTagName): CssSelector {
  return selectBy(tagName)
}

/**
 * Creates a CSS selector builder for the universal selector (*).
 *
 * @returns A new CssSelector instance that matches all elements
 *
 * @example Selecting all elements
 * ```typescript
 * const selector = selectAllElements().class('visible')
 * selector.toString() // => '*.visible'
 * ```
 */
export function selectAllElements(): CssSelector {
  return selectBy('*')
}

/**
 * Creates a CSS selector builder for an element with a specific ID.
 *
 * @param id - The ID to select
 * @returns A new CssSelector instance
 * @throws {Error} When the ID format is invalid
 *
 * @example Selecting by ID
 * ```typescript
 * const selector = selectById('main-content')
 * selector.toString() // => '#main-content'
 * ```
 */
export function selectById(id: string): CssSelector {
  return selectBy('').id(id)
}

/**
 * Creates a CSS selector builder for elements with a specific class name.
 *
 * @param className - The class name to select
 * @returns A new CssSelector instance
 * @throws {Error} When the class name format is invalid
 *
 * @example Selecting by class
 * ```typescript
 * const selector = selectByClass('highlighted')
 * selector.toString() // => '.highlighted'
 * ```
 */
export function selectByClass(className: string): CssSelector {
  return selectBy('').class(className)
}

/**
 * Creates a CSS selector builder for elements with a specific attribute.
 *
 * @param attribute - The attribute name to select
 * @param value - Optional attribute value to match
 * @returns A new CssSelector instance
 * @throws {Error} When the attribute name format is invalid
 *
 * @example Selecting by attribute
 * ```typescript
 * selectByAttribute('disabled').toString() // => '[disabled]'
 * selectByAttribute('data-role', 'button').toString() // => '[data-role="button"]'
 * ```
 */
export function selectByAttribute(attribute: string, value?: string): CssSelector {
  return selectBy('').attribute(attribute, value)
}
