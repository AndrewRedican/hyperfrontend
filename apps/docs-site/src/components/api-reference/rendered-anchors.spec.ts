import type { EntryModel } from './api-entries'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { duplicateIds } from '../../lib/duplicate-ids'
import { BUNDLE, PACKAGE } from './__test-utils__/bundle'
import { entryAnchors, entryModel, landingAnchors, landingModel } from './api-entries'
import { collectModules } from './api-exports'
import { ModuleGroupedView } from './module-grouped-view'
import { ScopedApiReference } from './scoped-api-reference'

/**
 * The `api-` ids a rendered page carries, in document order.
 *
 * @param html - The rendered markup
 * @returns The ids other than the reference section's own
 */
function apiIds(html: string): string[] {
  return [...html.matchAll(/\sid="(api-[^"]+)"/g)].map((match) => match[1] as string).filter((id) => id !== 'api-reference')
}

const model = entryModel(BUNDLE, PACKAGE, 'bundle') as EntryModel
const entryHtml = renderToStaticMarkup(
  createElement(ScopedApiReference, { model, packageName: PACKAGE, libraryHref: '/docs/libraries/pkg/', entries: [] })
)
const landingHtml = renderToStaticMarkup(createElement(ModuleGroupedView, { data: BUNDLE, libraryHref: '/docs/libraries/pkg/' }))

describe('rendered entry page', () => {
  it('carries exactly the ids its model names, the ones the link checks accept', () => {
    expect(apiIds(entryHtml).sort()).toEqual([...entryAnchors(model)].sort())
  })

  it('gives no id twice', () => {
    expect(duplicateIds(entryHtml)).toEqual([])
  })

  it('renders a re-exported name as a link to the entry that documents it', () => {
    expect(entryHtml).toContain('id="api-runExecutor" href="/docs/libraries/pkg/bundle/worker/#api-runExecutor"')
  })

  it('leaves an external base member out and says what the type extends', () => {
    expect({
      member: entryHtml.includes('alert'),
      note: entryHtml.includes('the 1 members it inherits from outside this package'),
    }).toEqual({
      member: false,
      note: true,
    })
  })

  it('renders a constant holding a function with its signature', () => {
    expect(
      renderToStaticMarkup(
        createElement(ScopedApiReference, {
          model: entryModel(BUNDLE, PACKAGE, 'bundle/worker') as EntryModel,
          packageName: PACKAGE,
          libraryHref: '/',
          entries: [],
        })
      )
    ).toContain('id="api-encrypt-param-data"')
  })

  it('shows a contents line linking each section', () => {
    expect(entryHtml).toMatch(
      /href="#scoped-api-functions"[^>]*>Functions \(1\)<\/a>.*href="#scoped-api-reexports"[^>]*>Re-exported \(2\)<\/a>/
    )
  })
})

describe('rendered landing page', () => {
  it('carries exactly the ids its model names', () => {
    expect(apiIds(landingHtml).sort()).toEqual([...landingAnchors(landingModel(collectModules(BUNDLE)))].sort())
  })

  it('gives no id twice, though both twins are documented', () => {
    expect(duplicateIds(landingHtml)).toEqual([])
  })

  it('links each entry below the root to its page, and the root to none', () => {
    expect([...landingHtml.matchAll(/<a href="([^"#]+)" aria-label="[^"]+ page"/g)].map((match) => match[1])).toEqual([
      '/docs/libraries/pkg/browser/twin/',
      '/docs/libraries/pkg/bundle/',
      '/docs/libraries/pkg/bundle/worker/',
      '/docs/libraries/pkg/node/twin/',
    ])
  })
})
