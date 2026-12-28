import { describe, expect, it } from 'vitest'
import { exportSize, mebibytes, RELEASE_LIMITS, releaseProblems } from './release-limits'

describe('mebibytes', () => {
  it('reads bytes as MiB to one decimal', () => {
    expect(mebibytes(37471527)).toBe('35.7 MiB')
  })
})

describe('exportSize', () => {
  it('adds up the files', () => {
    expect(
      exportSize([
        { path: 'index.html', size: 10 },
        { path: '404.html', size: 5 },
      ])
    ).toBe(15)
  })

  it('is nothing for an empty export', () => {
    expect(exportSize([])).toBe(0)
  })
})

describe('releaseProblems', () => {
  it('finds none in an export whose largest file is exactly the file limit', () => {
    expect(
      releaseProblems([
        { path: 'index.html', size: 1024 },
        { path: 'video/film.mp4', size: RELEASE_LIMITS.file },
      ])
    ).toEqual([])
  })

  it('names each file over the file limit, by path', () => {
    expect(
      releaseProblems([
        { path: 'video/film.mp4', size: 37471527 },
        { path: 'index.html', size: 1024 },
        { path: 'media/console.mp4', size: RELEASE_LIMITS.file + 1 },
      ])
    ).toEqual([
      'media/console.mp4 is 25.0 MiB, over the 25.0 MiB one file may be.',
      'video/film.mp4 is 35.7 MiB, over the 25.0 MiB one file may be.',
    ])
  })

  it('finds none in an export exactly the size of a release', () => {
    expect(
      releaseProblems(Array.from({ length: 64 }, (_, index) => ({ path: `chunk-${index}.js`, size: RELEASE_LIMITS.release / 64 })))
    ).toEqual([])
  })

  it('says by how much an export is over the release limit, and in how many files', () => {
    expect(
      releaseProblems(Array.from({ length: 65 }, (_, index) => ({ path: `chunk-${index}.js`, size: RELEASE_LIMITS.release / 64 })))
    ).toEqual(['The export is 1040.0 MiB in 65 files, over the 1024.0 MiB one release may be.'])
  })
})
