import { describe, expect, it } from '@hyperfrontend/testing'
import { compareReleases, daysBetween, isDay, isRelease } from './releases'

describe('isRelease', () => {
  it('accepts major.minor.patch', () => {
    expect(isRelease('22.24.0')).toBe(true)
  })

  it('refuses anything else', () => {
    expect(['22.24', '22.24.0.1', '22.x.0', '22..0', 'v22.24.0', ''].filter(isRelease)).toEqual([])
  })
})

describe('isDay', () => {
  it('accepts YYYY-MM-DD', () => {
    expect(isDay('2027-04-30')).toBe(true)
  })

  it('refuses anything else, a month that does not exist included', () => {
    expect(['2027-4-30', '27-04-30', '2027-04', '2027-04-3x', '2027-13-01', ''].filter(isDay)).toEqual([])
  })
})

describe('compareReleases', () => {
  it('orders releases by major, then minor, then patch, as numbers', () => {
    expect(['24.0.0', '22.24.0', '22.3.1', '22.3.0'].sort(compareReleases)).toEqual(['22.3.0', '22.3.1', '22.24.0', '24.0.0'])
  })
})

describe('daysBetween', () => {
  it('counts the days from one day to a later one', () => {
    expect(daysBetween('2027-03-31', '2027-04-30')).toBe(30)
  })
})
