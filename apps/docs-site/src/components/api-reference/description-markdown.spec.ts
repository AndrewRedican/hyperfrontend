import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DescriptionMarkdown } from './description-markdown'

/**
 * Renders a JSDoc description the way the API reference does.
 *
 * @param text - The description's markdown
 * @returns The rendered markup
 */
function render(text: string): string {
  return renderToStaticMarkup(createElement(DescriptionMarkdown, { text }))
}

describe('DescriptionMarkdown', () => {
  it('keeps the asterisks of a code span literal', () => {
    expect(render('Nested quantifiers: `(a*)*`')).toContain('>(a*)*</code>')
  })

  it('reads no emphasis across two code spans', () => {
    expect(render('Wildcards: `.*` and `.*`')).not.toContain('<em>')
  })

  it('renders emphasis outside a code span', () => {
    expect(render('A *soft* word beside `a*b*`')).toContain('<em>soft</em>')
  })

  it('renders bold outside a code span', () => {
    expect(render('A **strong** word beside `a*b*`')).toContain('<strong>strong</strong>')
  })

  it('keeps the asterisks of a code span in a list item', () => {
    expect(render('Cases:\n- Wildcards: `.*.*`')).toContain(
      '<li>Wildcards: <code class="bg-slate-100 dark:bg-slate-800 px-1 py-0.5 rounded-sm">.*.*</code></li>'
    )
  })
})
