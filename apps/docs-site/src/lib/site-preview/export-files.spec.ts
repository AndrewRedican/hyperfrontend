import { describe, expect, it } from 'vitest'
import { byteRange, contentTypeOf, exportAnswer, retargetOrigin } from './export-files'

const FILES = ['index.html', '404.html', '_headers', 'docs/index.html', 'docs/a.md', 'llms.txt']
const isFile = (file: string): boolean => FILES.includes(file)

describe('exportAnswer', () => {
  it.each([
    ['/', 'index.html'],
    ['/docs/', 'docs/index.html'],
    ['/docs', 'docs/index.html'],
    ['/docs/a.md', 'docs/a.md'],
    ['/llm%73.txt', 'llms.txt'],
  ])('answers %s with %s', (path, file) => {
    expect(exportAnswer(path, isFile)).toEqual({ file, status: 200 })
  })

  it.each(['/missing/', '/_headers', '/docs/../_headers', '/%2e%2e/secret', '/docs/%E0%A4%A', 'docs/', '/docs//a.md'])(
    'answers %s with the 404 page',
    (path) => {
      expect(exportAnswer(path, isFile)).toEqual({ file: '404.html', status: 404 })
    }
  )

  it('answers with no file when the export has no 404 page', () => {
    expect(exportAnswer('/missing/', (file) => file === 'index.html')).toEqual({ file: null, status: 404 })
  })
})

describe('contentTypeOf', () => {
  it.each([
    ['docs/index.html', 'text/html; charset=utf-8'],
    ['sitemap.xml', 'application/xml'],
    ['video/FILM.MP4', 'video/mp4'],
    ['blob.bin', 'application/octet-stream'],
  ])('types %s as %s', (file, type) => {
    expect(contentTypeOf(file)).toBe(type)
  })
})

describe('byteRange', () => {
  it.each([
    ['bytes=0-1', { start: 0, end: 1 }],
    ['bytes=5-', { start: 5, end: 9 }],
    ['bytes=5-50', { start: 5, end: 9 }],
    ['bytes=-3', { start: 7, end: 9 }],
    ['bytes=-30', { start: 0, end: 9 }],
  ])('reads %s of ten bytes', (header, range) => {
    expect(byteRange(header, 10)).toEqual(range)
  })

  it.each(['bytes=10-', 'bytes=4-2', 'bytes=-0'])('finds %s of ten bytes unsatisfiable', (header) => {
    expect(byteRange(header, 10)).toBe('unsatisfiable')
  })

  it('finds a suffix of an empty file unsatisfiable', () => {
    expect(byteRange('bytes=-1', 0)).toBe('unsatisfiable')
  })

  it.each(['bytes=-', 'bytes=0-1,3-4', 'items=0-1'])('answers %s with the whole file', (header) => {
    expect(byteRange(header, 10)).toBeNull()
  })
})

describe('retargetOrigin', () => {
  const deployed = 'https://www.hyperfrontend.dev'
  const review = 'http://localhost:3200'

  it('points every link to the deployed site at the review', () => {
    expect(retargetOrigin(`[a](${deployed}/a.md) ${deployed}\n<${deployed}>`, deployed, review)).toBe(
      `[a](${review}/a.md) ${review}\n<${review}>`
    )
  })

  it('leaves another host that starts with the deployed origin as written', () => {
    expect(retargetOrigin(`${deployed}.evil.dev/x ${deployed}-x/`, deployed, review)).toBe(`${deployed}.evil.dev/x ${deployed}-x/`)
  })

  it('leaves text without the origin as it is', () => {
    expect(retargetOrigin('https://github.com/x', deployed, review)).toBe('https://github.com/x')
  })
})
