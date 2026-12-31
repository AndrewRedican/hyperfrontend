import { describe, expect, it } from 'vitest'
import { canonicalHref, linkedPageRoute } from './canonical-href'

describe('canonicalHref', () => {
  it.each([
    ['/docs/libraries/server', '/docs/libraries/server/'],
    ['/docs/libraries/server#install', '/docs/libraries/server/#install'],
    ['/docs/guides?type=tutorial', '/docs/guides/?type=tutorial'],
    ['/docs/guides/', '/docs/guides/'],
    ['/', '/'],
  ])('writes the page link %s as %s', (href, expected) => {
    expect(canonicalHref(href)).toBe(expected)
  })

  it.each([
    ['https://www.hyperfrontend.dev/docs/libraries/server', '/docs/libraries/server/'],
    ['https://hyperfrontend.dev/docs/guides?type=tutorial', '/docs/guides/?type=tutorial'],
    ['http://www.hyperfrontend.dev', '/'],
    ['https://www.hyperfrontend.dev#top', '/#top'],
  ])('makes the absolute link %s site-relative as %s', (href, expected) => {
    expect(canonicalHref(href)).toBe(expected)
  })

  it.each([
    '/llms.txt',
    '/docs/quick-start.md',
    'https://github.com/x',
    '//cdn.example.com/x',
    '#usage',
    'mailto:support@hyperfrontend.dev',
  ])('leaves %s as written', (href) => {
    expect(canonicalHref(href)).toBe(href)
  })
})

describe('linkedPageRoute', () => {
  it.each([
    ['/docs/guides?type=tutorial', '/docs/guides/'],
    ['https://www.hyperfrontend.dev/docs/libraries/features#host', '/docs/libraries/features/'],
    ['/', '/'],
  ])('reads %s as a link to %s', (href, expected) => {
    expect(linkedPageRoute(href)).toBe(expected)
  })

  it.each(['/docs/quick-start.md', 'https://github.com/x', '#usage'])('reads %s as no page of the site', (href) => {
    expect(linkedPageRoute(href)).toBeNull()
  })
})
