import { describe, expect, it } from 'vitest'
import { isInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { parseFeedbackPolicy, readFeedbackPolicy } from './feedback-policy'

const SOURCE = `const immutable = {
  surfaces: ['/', '/docs'],
  retention: { ratingsDays: 730, reportsDays: 180, contactDays: 90 },
}`

describe('parseFeedbackPolicy', () => {
  it('reads the sections and the retention a configuration writes', () => {
    expect(parseFeedbackPolicy(SOURCE)).toEqual({
      surfaces: ['/', '/docs'],
      retention: { ratingsDays: 730, reportsDays: 180, contactDays: 90 },
    })
  })

  it('fails loudly when retention is no longer a literal', () => {
    expect(() => parseFeedbackPolicy(SOURCE.replace(/retention: \{[^}]*\}/, 'retention: RETENTION'))).toThrow(
      'no longer writes retention as a literal'
    )
  })

  it('fails loudly when a period is missing', () => {
    expect(() => parseFeedbackPolicy(SOURCE.replace('contactDays: 90', 'contactDays: NINETY'))).toThrow('retention.contactDays')
  })
})

describe('readFeedbackPolicy', () => {
  it('reads whole, positive periods from the service the site publishes them for', () => {
    expect(values(readFeedbackPolicy().retention).every((days) => isInteger(days) && days > 0)).toBe(true)
  })

  it('reads the contact period as shorter than its report, as the privacy page says', () => {
    const { retention } = readFeedbackPolicy()
    expect(retention.contactDays).toBeLessThan(retention.reportsDays)
  })
})
