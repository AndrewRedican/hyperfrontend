import { readFileSync } from 'node:fs'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../../service.config'
import { isRefusal, readDeletion, readRating, readReport } from './submissions'

/** One fixture of the published contract: a submission and what the service answers it. */
interface Fixture {
  /** What it shows. */
  readonly name: string
  /** The body a client sends. */
  readonly request: unknown
  /** The status the service answers. */
  readonly status: 201 | 204 | 400 | 404
  /** The body the service answers, `null` for none; a report's reference and deletion code stand for any. */
  readonly answer: Readonly<Record<string, unknown>> | null
}

/** The fixtures a client of the contract tests against, as published beside the service. */
const FIXTURES = parse(readFileSync(new URL('../../contract/v1/fixtures.json', import.meta.url), 'utf8')) as {
  readonly ratings: readonly Fixture[]
  readonly reports: readonly Fixture[]
  readonly deletions: readonly Fixture[]
}

/**
 * Writes what the service answers a submission, as far as its readers decide it, in the shape a fixture writes it.
 *
 * @param read - What a reader made of the submission.
 * @param named - The reference and the deletion code a kept report is answered with, or nothing for a rating.
 * @returns The status and the body.
 */
function answered(
  read: ReturnType<typeof readRating> | ReturnType<typeof readReport>,
  named: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> {
  if (isRefusal(read)) return { status: 400, answer: { schema: 1, ...read } }
  return { status: 201, answer: { schema: 1, ...named } }
}

describe('the published fixtures of contract 1', () => {
  it.each(FIXTURES.ratings.map((fixture) => [fixture.name, fixture] as const))(
    'answers the rating fixture "%s" as it says',
    (_name, fixture) => {
      expect(answered(readRating(fixture.request, config.immutable.surfaces), {})).toEqual({
        status: fixture.status,
        answer: fixture.answer,
      })
    }
  )

  it.each(FIXTURES.reports.map((fixture) => [fixture.name, fixture] as const))(
    'answers the report fixture "%s" as it says',
    (_name, fixture) => {
      const { reference, deletionCode } = fixture.answer ?? {}
      expect(answered(readReport(fixture.request, config.immutable.surfaces), { reference, deletionCode })).toEqual({
        status: fixture.status,
        answer: fixture.answer,
      })
    }
  )

  it.each(FIXTURES.deletions.map((fixture) => [fixture.name, fixture] as const))(
    'reads the deletion fixture "%s" as it says',
    (_name, fixture) => {
      const read = readDeletion(fixture.request)
      // how: a code that reads may still delete nothing, which only the store decides, so a fixture of 204 or 404 is held to reading
      expect(isRefusal(read) ? { status: 400, answer: { schema: 1, ...read } } : 'reads').toEqual(
        fixture.status === 400 ? { status: fixture.status, answer: fixture.answer } : 'reads'
      )
    }
  )
})
