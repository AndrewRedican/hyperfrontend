import { describe, expect, it } from 'vitest'
import { measuredPageLocation, measuredReferrer } from './analytics-url'

const BASE = 'https://www.hyperfrontend.dev'

describe('measuredPageLocation', () => {
  it('drops a reader-typed search and the fragment', () => {
    expect(measuredPageLocation(`${BASE}/docs/guides/?q=retry+state&type=how-to#filters`, { advertising: false })).toBe(
      `${BASE}/docs/guides/`
    )
  })

  it('keeps the campaign parameters an advertiser wrote into the link', () => {
    const href = `${BASE}/?utm_source=newsletter&utm_medium=email&utm_campaign=launch&utm_term=forge&utm_content=hero&utm_id=7&ref=x`
    expect(measuredPageLocation(href, { advertising: false })).toBe(
      `${BASE}/?utm_source=newsletter&utm_medium=email&utm_campaign=launch&utm_term=forge&utm_content=hero&utm_id=7`
    )
  })

  it('drops a campaign value that carries an address or runs past its bound', () => {
    const long = 'x'.repeat(101)
    expect(
      measuredPageLocation(`${BASE}/?utm_source=mail&utm_content=reader%40example.com&utm_campaign=${long}`, { advertising: false })
    ).toBe(`${BASE}/?utm_source=mail`)
  })

  it('measures a ref mark as the campaign it names', () => {
    expect(measuredPageLocation(`${BASE}/solutions/forge/?ref=talk-2027-01&q=x`, { advertising: false })).toBe(
      `${BASE}/solutions/forge/?utm_source=ref&utm_medium=link&utm_campaign=talk-2027-01`
    )
  })

  it("lets a link's own tags win over its ref mark", () => {
    expect(measuredPageLocation(`${BASE}/?utm_source=newsletter&ref=talk`, { advertising: false })).toBe(`${BASE}/?utm_source=newsletter`)
  })

  it('ignores a ref mark that is not a short lower-case id', () => {
    expect(
      ['Talk', 'a b', 'me@example.com', 'x'.repeat(41), '-lead', ''].map((ref) =>
        measuredPageLocation(`${BASE}/?ref=${encodeURIComponent(ref)}`, { advertising: false })
      )
    ).toEqual(Array(6).fill(`${BASE}/`))
  })

  it('drops ad click identifiers without the advertising grant', () => {
    expect(measuredPageLocation(`${BASE}/?gclid=abc&gbraid=def&wbraid=ghi`, { advertising: false })).toBe(`${BASE}/`)
  })

  it('keeps ad click identifiers under the advertising grant', () => {
    expect(measuredPageLocation(`${BASE}/?gclid=abc&q=x`, { advertising: true })).toBe(`${BASE}/?gclid=abc`)
  })

  it('answers empty for an address that is not absolute http(s)', () => {
    expect([
      measuredPageLocation('', { advertising: false }),
      measuredPageLocation('/docs/', { advertising: false }),
      measuredPageLocation('javascript:alert(1)', { advertising: false }),
    ]).toEqual(['', '', ''])
  })
})

describe('measuredReferrer', () => {
  it('keeps another site only to its origin and path', () => {
    expect(measuredReferrer('https://www.google.com/search?q=hyperfrontend#x')).toBe('https://www.google.com/search')
  })

  it('answers empty without a referrer', () => {
    expect([measuredReferrer(''), measuredReferrer('not a url'), measuredReferrer('file:///etc/hosts')]).toEqual(['', '', ''])
  })
})
