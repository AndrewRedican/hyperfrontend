import { describe, expect, it } from '@hyperfrontend/testing'
import { isRatingDocument, isReportDocument } from './documents'

const RATING = { question: 'usefulness', surface: '/docs', stars: 4, at: 1 }
const REPORT = {
  kind: 'problem',
  surface: null,
  text: 'x',
  contact: null,
  at: 1,
  status: 'new',
  reviewedAt: null,
  keyDigest: '0'.repeat(64),
}

describe('isRatingDocument', () => {
  it.each([RATING, { ...RATING, question: 'satisfaction', surface: null }])('takes %j', (value) => {
    expect(isRatingDocument(value)).toBe(true)
  })

  it.each([
    null,
    [],
    'rating',
    { ...RATING, question: 'x' },
    { ...RATING, surface: 7 },
    { ...RATING, stars: 'four' },
    { ...RATING, at: -1 },
  ])('refuses %j', (value) => {
    expect(isRatingDocument(value)).toBe(false)
  })
})

describe('isReportDocument', () => {
  it.each([REPORT, { ...REPORT, kind: 'suggestion', surface: '/docs', contact: 'a@b.c', status: 'reviewed', reviewedAt: 2 }])(
    'takes %j',
    (value) => {
      expect(isReportDocument(value)).toBe(true)
    }
  )

  it.each([
    null,
    { ...REPORT, kind: 'x' },
    { ...REPORT, surface: 7 },
    { ...REPORT, text: null },
    { ...REPORT, contact: 7 },
    { ...REPORT, at: 'now' },
    { ...REPORT, status: 'open' },
    { ...REPORT, keyDigest: null },
    { ...REPORT, keyDigest: 'A'.repeat(64) },
    { ...REPORT, reviewedAt: 'then' },
  ])('refuses %j', (value) => {
    expect(isReportDocument(value)).toBe(false)
  })
})
