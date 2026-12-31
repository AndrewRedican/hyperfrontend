import { describe, expect, it } from 'vitest'
import { edgeHeaders, MARKDOWN_CONTENT_TYPE } from '../edge-headers'
import { edgeHeadersFor, parseEdgeRules } from './edge-rules'

describe('parseEdgeRules', () => {
  it('reads each path with the headers indented under it', () => {
    expect(parseEdgeRules('/*\n  A: 1\n  B: x: y\n\n/docs/a.md\n\tContent-Type: text/plain\n')).toEqual([
      { path: '/*', headers: { A: '1', B: 'x: y' } },
      { path: '/docs/a.md', headers: { 'Content-Type': 'text/plain' } },
    ])
  })

  it('ignores a header line before any path', () => {
    expect(parseEdgeRules('  A: 1\n/x\n')).toEqual([{ path: '/x', headers: {} }])
  })

  it('reads back the file a deployment writes', () => {
    expect(parseEdgeRules(edgeHeaders(['/docs/a.md'])).at(-1)).toEqual({
      path: '/docs/a.md',
      headers: { 'Content-Type': MARKDOWN_CONTENT_TYPE },
    })
  })
})

describe('edgeHeadersFor', () => {
  const rules = parseEdgeRules('/*\n  A: 1\n  C: all\n\n/video/*\n  B: 2\n\n/video/film.mp4\n  C: film\n')

  it('adds up the headers of every pattern a path matches, a later rule winning a name', () => {
    expect(edgeHeadersFor(rules, '/video/film.mp4')).toEqual({ A: '1', B: '2', C: 'film' })
  })

  it('matches an exact path only as written', () => {
    expect(edgeHeadersFor(rules, '/video/film.mp4.bak')).toEqual({ A: '1', B: '2', C: 'all' })
  })
})
