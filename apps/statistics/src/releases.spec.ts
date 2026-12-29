import type { ServiceResponse } from '@hyperfrontend/server'
import type { FactsDocument } from './facts/facts'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { describe, expect, it } from '@hyperfrontend/testing'
import { answerReleases } from './releases'

const FEATURES = '@hyperfrontend/features'
const NEXUS = '@hyperfrontend/nexus'

/**
 * The facts of a package whose versions were published at the times given.
 *
 * @param published - The time of each version, by version, in the order npm lists them
 * @returns The facts, their newest manifest that of `1.0.0`
 */
function factsOf(published: Readonly<Record<string, string>>): FactsDocument {
  return { version: '1.0.0', license: 'MIT', node: '>=18.0.0', sideEffects: false, published, checkedAt: '2026-09-12T12:00:00.000Z' }
}

/** The facts held of two packages: one with three versions npm lists out of the order it published them in, one with one version. */
const HELD = createMap([
  [NEXUS, factsOf({ '1.0.0': '2026-09-11T09:00:00.000Z' })],
  [
    FEATURES,
    factsOf({
      '1.0.0': '2026-09-03T10:00:00.000Z',
      '0.9.1': '2026-09-05T10:00:00.000Z',
      '0.9.0': '2026-09-01T10:00:00.000Z',
    }),
  ],
])

/**
 * The JSON a response carries.
 *
 * @param response - What the route answered
 * @returns Its body, parsed
 */
function bodyOf(response: ServiceResponse): unknown {
  return parse(String(response.body))
}

describe('answerReleases', () => {
  it('answers the tracked packages in their order, each with its versions from the first published to the last', () => {
    expect(bodyOf(answerReleases([FEATURES, NEXUS], HELD))).toEqual({
      schema: 1,
      packages: [
        {
          package: FEATURES,
          versions: [
            { version: '0.9.0', publishedAt: '2026-09-01T10:00:00.000Z' },
            { version: '1.0.0', publishedAt: '2026-09-03T10:00:00.000Z' },
            { version: '0.9.1', publishedAt: '2026-09-05T10:00:00.000Z' },
          ],
        },
        { package: NEXUS, versions: [{ version: '1.0.0', publishedAt: '2026-09-11T09:00:00.000Z' }] },
      ],
    })
  })

  it('orders a time written without its fraction of a second by the moment it names', () => {
    const held = createMap([[NEXUS, factsOf({ '1.0.1': '2026-09-11T09:00:00.500Z', '1.0.0': '2026-09-11T09:00:00Z' })]])
    expect(bodyOf(answerReleases([NEXUS], held))).toEqual({
      schema: 1,
      packages: [
        {
          package: NEXUS,
          versions: [
            { version: '1.0.0', publishedAt: '2026-09-11T09:00:00Z' },
            { version: '1.0.1', publishedAt: '2026-09-11T09:00:00.500Z' },
          ],
        },
      ],
    })
  })

  it('lists a tracked package no facts are held of with no versions', () => {
    expect(bodyOf(answerReleases([NEXUS], createMap()))).toEqual({ schema: 1, packages: [{ package: NEXUS, versions: [] }] })
  })

  it('leaves out a package the settings do not track', () => {
    expect(bodyOf(answerReleases([NEXUS], HELD))).toEqual({
      schema: 1,
      packages: [{ package: NEXUS, versions: [{ version: '1.0.0', publishedAt: '2026-09-11T09:00:00.000Z' }] }],
    })
  })

  it('lets a client or a cache reuse an answer for a few minutes', () => {
    expect(answerReleases([NEXUS], HELD)).toEqual(
      expect.objectContaining({ status: 200, headers: expect.objectContaining({ 'Cache-Control': 'public, max-age=300' }) })
    )
  })
})
