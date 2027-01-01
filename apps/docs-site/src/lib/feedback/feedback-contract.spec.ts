import type { RatingInput, ReportInput } from './feedback-client'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { deletionBody, LONGEST_REPORT_TEXT, ratingBody, readAnswer, reportBody } from './feedback-client'
import { readFeedbackPolicy } from './feedback-policy'
import { FEEDBACK_SECTIONS } from './feedback-surface'

const FEEDBACK_ROOT = resolve(process.cwd(), '../feedback')

/** One request and answer pair of the service's published contract. */
interface Fixture {
  /** What the pair shows */
  name: string
  /** The body sent */
  request: Record<string, unknown>
  /** The status answered */
  status: number
  /** The body answered */
  answer?: unknown
}

/** The service's contract fixtures, by route. */
const FIXTURES = parse(readFileSync(resolve(FEEDBACK_ROOT, 'contract/v1/fixtures.json'), 'utf-8')) as Record<
  'ratings' | 'reports' | 'deletions',
  Fixture[]
>

/**
 * The fixtures of one route the service accepted.
 *
 * @param route - Which of the service's routes
 * @returns Its accepted pairs
 */
function accepted(route: 'ratings' | 'reports' | 'deletions'): Fixture[] {
  return FIXTURES[route].filter((fixture) => fixture.status < 300)
}

describe('the feedback service contract, version 1', () => {
  it.each(accepted('ratings').map((fixture) => [fixture.name, fixture] as const))(
    'builds the rating the service took: %s',
    (_, fixture) => {
      expect(ratingBody(fixture.request as unknown as RatingInput)).toEqual(fixture.request)
    }
  )

  it.each(accepted('reports').map((fixture) => [fixture.name, fixture] as const))(
    'builds the report the service took: %s',
    (_, fixture) => {
      const { kind, surface, text, contact } = fixture.request as Record<string, string | undefined>
      expect(reportBody({ kind, surface: surface ?? null, text, contact } as ReportInput)).toEqual(fixture.request)
    }
  )

  it.each(accepted('deletions').map((fixture) => [fixture.name, fixture] as const))(
    'builds the deletion the service took: %s',
    (_, fixture) => {
      expect(deletionBody(fixture.request['code'] as string)).toEqual(fixture.request)
    }
  )

  it.each(FIXTURES.reports.filter((fixture) => fixture.status === 201).map((fixture) => [fixture.name, fixture] as const))(
    'shows the deletion code the service answered: %s',
    (_, fixture) => {
      expect(readAnswer('reports', { status: 201, retryAfter: null, body: fixture.answer })).toEqual({
        status: 'reported',
        deletionCode: (fixture.answer as Record<string, string>)['deletionCode'],
      })
    }
  )

  it('reads the service’s answer for an unknown code as unknown', () => {
    const fixture = FIXTURES.deletions.find((candidate) => candidate.status === 404) as Fixture
    expect(readAnswer('deletions', { status: 404, retryAfter: null, body: fixture.answer })).toEqual({ status: 'unknown-code' })
  })

  it('offers controls on exactly the sections the service takes', () => {
    expect(FEEDBACK_SECTIONS).toEqual(readFeedbackPolicy().surfaces)
  })

  it('bounds a report’s text where the service does', () => {
    const declared = /export const LONGEST_TEXT = (\d+)/.exec(readFileSync(resolve(FEEDBACK_ROOT, 'src/contract/submissions.ts'), 'utf-8'))
    expect(LONGEST_REPORT_TEXT).toBe(Number(declared?.[1]))
  })
})
