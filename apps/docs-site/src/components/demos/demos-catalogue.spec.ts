import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEMO_MANIFEST, liveDemos } from '../../lib/demo-manifest'
import { DemosCatalogue } from './demos-catalogue'

const html = renderToStaticMarkup(createElement(DemosCatalogue, { entries: DEMO_MANIFEST }))

/**
 * The addresses the rendered catalogue's anchors lead to, in document order, without a trailing slash.
 *
 * @param markup - The rendered markup
 * @returns Every anchor's `href`
 * @remarks Outside a Next build the router has no `trailingSlash` setting to honour, so the slash is dropped before comparing.
 */
function anchorTargets(markup: string): string[] {
  return [...markup.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((match) => (match[1] as string).replace(/\/$/, ''))
}

describe('the rendered catalogue', () => {
  it('mounts no live feature, however many demos it lists', () => {
    expect(html).not.toMatch(/<iframe|aria-label="Live /)
  })

  it('links each live demo to its own page exactly once', () => {
    expect(anchorTargets(html).sort()).toEqual(
      liveDemos()
        .map((entry) => `/demos/${entry.slug}`)
        .sort()
    )
  })

  it('gives every card its slug as an id, so an old carousel link lands on it', () => {
    expect(DEMO_MANIFEST.filter((entry) => !html.includes(` id="${entry.slug}"`)).map((entry) => entry.slug)).toEqual([])
  })

  it('renders every demo before any script runs, featured demo first', () => {
    expect([...html.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((match) => match[1])).toEqual([
      'Koi Pond',
      'Clock',
      'Heartbeat',
      'Chess',
      'Events',
      'File Share',
      'Views',
    ])
  })
})
