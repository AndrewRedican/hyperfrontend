import { describe, expect, it } from '@hyperfrontend/testing'
import config from '../service.config'
import { settingsProblems } from './settings-problems'

const SETTINGS = config.immutable

describe('settingsProblems', () => {
  it('finds nothing wrong with the deployed settings', () => {
    expect(settingsProblems(SETTINGS)).toEqual([])
  })

  it('names every problem the types cannot say', () => {
    expect(
      settingsProblems({
        tenant: '',
        operatorVariable: 'operator key',
        surfaces: ['/docs/', 'docs'],
        retention: { ratingsDays: 0, reportsDays: 0.5, contactDays: 4000 },
        capacity: { ratings: 0, reports: 100001 },
        limits: {
          perAddress: { limit: 0, perMs: 10, burst: 0 },
          reportsPerAddress: { limit: 1, perMs: 1000 },
          overall: { limit: 1, perMs: 1000, burst: 1 },
        },
      })
    ).toEqual([
      'tenant must be 1 to 64 characters.',
      'operatorVariable must match ^[A-Z][A-Z0-9_]{0,63}$.',
      'surfaces[0] must be "/" or a path such as "/docs".',
      'surfaces[1] must be "/" or a path such as "/docs".',
      'retention.ratingsDays must be an integer from 1 to 3660.',
      'retention.reportsDays must be an integer from 1 to 3660.',
      'retention.contactDays must be an integer from 1 to 3660.',
      'retention.contactDays must be at most retention.reportsDays.',
      'capacity.ratings must be an integer from 1 to 1000000.',
      'capacity.reports must be an integer from 1 to 100000.',
      'limits.perAddress.limit must be an integer from 1 to 1000000.',
      'limits.perAddress.perMs must be an integer from 1000 to 86400000.',
      'limits.perAddress.burst must be an integer from 1 to 1000000.',
    ])
  })

  it('wants at least one section', () => {
    expect(settingsProblems({ ...SETTINGS, surfaces: [] })).toEqual(['surfaces must hold 1 to 64 sections.'])
  })
})
