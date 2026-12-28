import { describe, expect, it } from 'vitest'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { dayNumber } from './calendar'
import { DEFAULT_VIEW, downloadsViewHref, rangeOf, readDownloadsView, resolveRange, viewBounds } from './view'

const known = ['@hyperfrontend/features', '@hyperfrontend/builder']

/**
 * Read a query string as a view.
 *
 * @param query - The query string, without its question mark
 * @returns The view
 */
function read(query: string) {
  return readDownloadsView(createURLSearchParams(query), known)
}

describe('readDownloadsView', () => {
  it('reads a link that names nothing as the default view', () => {
    expect(read('')).toEqual(DEFAULT_VIEW)
  })

  it('reads the package a package page links with', () => {
    expect(read('package=%40hyperfrontend%2Ffeatures').packages).toEqual(['@hyperfrontend/features'])
  })

  it('reads several packages in the order named', () => {
    expect(read('package=%40hyperfrontend%2Fbuilder%2C%40hyperfrontend%2Ffeatures').packages).toEqual([
      '@hyperfrontend/builder',
      '@hyperfrontend/features',
    ])
  })

  it('ignores a package it does not know', () => {
    expect(read('package=left-pad,%40hyperfrontend%2Ffeatures').packages).toEqual(['@hyperfrontend/features'])
  })

  it('reads a package named twice once', () => {
    expect(read('package=%40hyperfrontend%2Ffeatures,%40hyperfrontend%2Ffeatures').packages).toEqual(['@hyperfrontend/features'])
  })

  it('reads the cumulative measure', () => {
    expect(read('view=cumulative').measure).toBe('cumulative')
  })

  it('reads a granularity', () => {
    expect(read('per=quarter').granularity).toBe('quarter')
  })

  it('falls back from a granularity of no such name', () => {
    expect(read('per=fortnight').granularity).toBe('week')
  })

  it('reads a preset range', () => {
    expect(read('range=3m').range).toBe('3m')
  })

  it('reads a range of two days', () => {
    expect(read('from=2026-06-01&to=2026-09-30').range).toEqual({ from: '2026-06-01', to: '2026-09-30' })
  })

  it('ignores a range whose ends are out of order', () => {
    expect(read('from=2026-09-30&to=2026-06-01').range).toBe('1y')
  })

  it('ignores a range whose end is no day', () => {
    expect(read('from=2026-06-01&to=soon').range).toBe('1y')
  })

  it('reads what the packages are ranked by', () => {
    expect(read('rank=growth').rank).toBe('growth')
  })

  it('reads the release marks as off only when told', () => {
    expect(read('releases=off').releases).toBe(false)
  })

  it('reads the average and the first-party estimate as on only when told', () => {
    expect(read('average=on&first-party=on')).toMatchObject({ average: true, firstParty: true })
  })
})

describe('downloadsViewHref', () => {
  it('names nothing for the default view', () => {
    expect(downloadsViewHref('/docs/downloads/', DEFAULT_VIEW)).toBe('/docs/downloads/')
  })

  it('writes a link the reader reads back unchanged', () => {
    const view = {
      packages: known,
      measure: 'cumulative',
      granularity: 'month',
      range: { from: '2026-06-01', to: '2026-09-30' },
      rank: 'total',
      releases: false,
      average: true,
      firstParty: true,
    } as const
    expect(read(downloadsViewHref('/docs/downloads/', view).split('?')[1])).toEqual(view)
  })

  it('writes a package name as a person would type it', () => {
    expect(downloadsViewHref('/docs/downloads/', { ...DEFAULT_VIEW, packages: ['@hyperfrontend/features'] })).toBe(
      '/docs/downloads/?package=@hyperfrontend/features'
    )
  })

  it('separates several packages with a bare comma', () => {
    expect(downloadsViewHref('/docs/downloads/', { ...DEFAULT_VIEW, packages: ['@hyperfrontend/features', '@hyperfrontend/forge'] })).toBe(
      '/docs/downloads/?package=@hyperfrontend/features,@hyperfrontend/forge'
    )
  })

  it('writes a preset other than the default', () => {
    expect(downloadsViewHref('/d/', { ...DEFAULT_VIEW, range: 'all' })).toBe('/d/?range=all')
  })
})

describe('viewBounds', () => {
  it('widens the history to whole periods', () => {
    expect(viewBounds(dayNumber('2026-02-15'), dayNumber('2026-12-27'), 'month')).toEqual({
      from: dayNumber('2026-02-01'),
      to: dayNumber('2026-12-31'),
    })
  })

  it('leaves a history of days as it is', () => {
    expect(viewBounds(10, 20, 'day')).toEqual({ from: 10, to: 20 })
  })
})

describe('resolveRange', () => {
  const bounds = { from: 0, to: 400 }

  it('reaches a preset back from the last day', () => {
    expect(resolveRange('3m', bounds)).toEqual({ from: 310, to: 400 })
  })

  it('shows everything for all', () => {
    expect(resolveRange('all', bounds)).toEqual(bounds)
  })

  it('shows everything for a preset longer than the history', () => {
    expect(resolveRange('1y', { from: 300, to: 400 })).toEqual({ from: 300, to: 400 })
  })

  it('holds a custom range inside the bounds', () => {
    expect(resolveRange({ from: '1969-12-01', to: '1970-01-11' }, bounds)).toEqual({ from: 0, to: 10 })
  })

  it('holds a custom range that lies past the bounds at their end', () => {
    expect(resolveRange({ from: '1980-01-01', to: '1980-02-01' }, bounds)).toEqual({ from: 400, to: 400 })
  })
})

describe('rangeOf', () => {
  const bounds = { from: 0, to: 400 }

  it('names a view that matches a preset by the preset', () => {
    expect(rangeOf({ from: 310, to: 400 }, bounds)).toBe('3m')
  })

  it('names the whole of a short history by the default preset', () => {
    expect(rangeOf({ from: 300, to: 400 }, { from: 300, to: 400 })).toBe('1y')
  })

  it('names any other view by its two days', () => {
    expect(rangeOf({ from: 5, to: 10 }, bounds)).toEqual({ from: '1970-01-06', to: '1970-01-11' })
  })
})
