import { describe, expect, it } from 'vitest'
import { feedbackSurface } from './feedback-surface'

describe('feedbackSurface', () => {
  it.each([
    ['/docs/libraries/server/', '/docs/libraries/server'],
    ['/docs/libraries/server', '/docs/libraries/server'],
    ['/', '/'],
    ['/demos/koi-pond/', '/demos/koi-pond'],
    ['/solutions/forge/', '/solutions/forge'],
    ['/architecture/', '/architecture'],
    ['/articles/microfrontends-from-first-principles/', '/articles/microfrontends-from-first-principles'],
  ])('names %s as %s', (pathname, surface) => {
    expect(feedbackSurface(pathname)).toBe(surface)
  })

  it('drops the query and fragment, so no campaign tag or ref mark reaches feedback', () => {
    expect(feedbackSurface('/docs/guides/x/?utm_source=news&ref=hn#step-3')).toBe('/docs/guides/x')
  })

  it.each([
    ['a page outside every section', '/privacy/'],
    ['a section name that only starts like one', '/docsy'],
    ['an upper-case path the service would refuse', '/docs/Libraries'],
    ['an encoded character', '/docs/caf%C3%A9'],
    ['an empty path', ''],
  ])('offers nothing on %s', (_, pathname) => {
    expect(feedbackSurface(pathname)).toBeNull()
  })

  it('offers nothing on a path longer than the service takes', () => {
    expect(feedbackSurface(`/docs/${'a'.repeat(60)}/${'b'.repeat(60)}/${'c'.repeat(60)}/${'d'.repeat(60)}/${'e'.repeat(10)}`)).toBeNull()
  })

  it('offers nothing on a path deeper than the service takes', () => {
    expect(feedbackSurface(`/docs${'/a'.repeat(12)}`)).toBeNull()
  })
})
