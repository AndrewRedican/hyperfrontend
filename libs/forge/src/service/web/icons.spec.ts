import { describe, expect, it } from '@hyperfrontend/testing'
import { icon, ICON_SPRITE, iconDocument } from './icons'

/**
 * Reads the ids of the symbols a sprite holds.
 *
 * @returns The ids, in the order of the sprite.
 */
function symbolIds(): string[] {
  return [...ICON_SPRITE.matchAll(/<symbol id="([^"]+)"/g)].map((match) => match[1] as string)
}

describe('icon', () => {
  it('writes a reference to the symbol of its name, sized 16 and hidden from a reader of the page aloud', () => {
    expect(icon('directory')).toBe(
      '<svg class="i" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><use href="#i-directory"/></svg>'
    )
  })

  it.each(['chevron', 'peek', 'copy', 'trunk', 'branch', 'tag', 'read', 'inspect', 'trace', 'auto', 'sun', 'moon'] as const)(
    'refers to a symbol the sprite holds for %s',
    (name) => {
      expect(symbolIds()).toContain((/href="#([^"]+)"/.exec(icon(name)) as RegExpExecArray)[1])
    }
  )
})

describe('ICON_SPRITE', () => {
  it('is one element a page holds out of sight and a reader of the page aloud is not told of', () => {
    expect([ICON_SPRITE.startsWith('<svg class="sprite" aria-hidden="true"><symbol '), ICON_SPRITE.endsWith('</symbol></svg>')]).toEqual([
      true,
      true,
    ])
  })

  it('holds each drawing once', () => {
    expect(symbolIds().filter((id, index, all) => all.indexOf(id) !== index)).toEqual([])
  })

  it('draws every symbol on the same field of 16', () => {
    expect([...ICON_SPRITE.matchAll(/<symbol id="[^"]+" viewBox="([^"]+)">/g)].filter((match) => match[1] !== '0 0 16 16')).toEqual([])
  })

  it('writes an icon of lines as one stroked path', () => {
    expect(ICON_SPRITE).toContain('<symbol id="i-chevron" viewBox="0 0 16 16"><path d="M6 3l5 5-5 5"/></symbol>')
  })

  it('writes the circles of an icon after its lines, each by its centre and its radius', () => {
    expect(ICON_SPRITE).toContain(
      '<symbol id="i-commit" viewBox="0 0 16 16"><path d="M1 8h3.75M11.25 8H15"/><circle cx="8" cy="8" r="3.25"/></symbol>'
    )
  })

  it('fills what an icon fills with the colour of the text, without a stroke', () => {
    expect(ICON_SPRITE).toContain(
      '<symbol id="i-auto" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.25"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" stroke="none"/></symbol>'
    )
  })

  it('names no colour of its own, so every icon takes the colour of the text around it', () => {
    expect(ICON_SPRITE).not.toMatch(/#[0-9a-f]{3}|rgb\(|hsl\(/i)
  })
})

describe('iconDocument', () => {
  it('writes an icon as a document of its own in one mid grey', () => {
    expect(iconDocument('mark')).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#7d7d7d" stroke-width="1.5" color="#7d7d7d">' +
        '<path d="M4.75 1.75h6.5l3 3v6.5l-3 3h-6.5l-3-3v-6.5z"/><path d="M6.5 6.5h3v3h-3z" fill="currentColor" stroke="none"/></svg>'
    )
  })

  it('holds the drawing itself and refers to no symbol, since no page is around it', () => {
    expect(iconDocument('commit')).not.toContain('<use')
  })
})
