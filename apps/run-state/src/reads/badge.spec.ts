import { describe, expect, it } from '@hyperfrontend/testing'
import { badge } from './badge'

describe('badge', () => {
  it.each([
    ['passing', 'build: passing', '#3c1'],
    ['failing', 'build: failing', '#e05d44'],
    ['unknown', 'build: no status', '#9f9f9f'],
  ] as const)('draws %s with its words and its ground', (status, label, ground) => {
    const image = badge(status)
    expect({
      title: image.includes(`<title>${label}</title>`),
      label: image.includes(`aria-label="${label}"`),
      ground: image.includes(`fill="${ground}"`),
    }).toEqual({
      title: true,
      label: true,
      ground: true,
    })
  })

  it('draws an image 20 units high that starts with the word build on dark grey', () => {
    expect(badge('passing')).toMatch(/^<svg [^>]*height="20".*<rect width="37" height="20" fill="#555"\/>.*>build<\/text>/)
  })
})
