import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { mapRows, parseArchitecture } from './architecture-page'
import { PRODUCTS } from './products'

const SOURCE = readFileSync(join(resolve(process.cwd(), '../..'), 'ARCHITECTURE.md'), 'utf-8')

/**
 * A document with every part the page draws, and the given changes.
 *
 * @param replace - Text to swap out of the fixture, and its replacement
 * @returns The document
 */
function fixture(replace: [string, string] = ['', '']): string {
  return [
    '# Title',
    '',
    'Lead sentence.',
    '',
    '## Solutions and libraries',
    '',
    'Intro.',
    '',
    '| Solution | Start with | Also part of it |',
    '| --- | --- | --- |',
    '| [Forge](/f/) | [`@hyperfrontend/forge`](/docs/libraries/forge/) | [`@hyperfrontend/server`](/docs/libraries/server/) |',
    '',
    'Libraries note.',
    '',
    ...PRODUCTS.flatMap((product) => [`### ${product.name}`, '', `${product.name} body.`, '']),
    '## Belonging is not importing',
    '',
    'First.',
    '',
    'Second.',
    '',
    '## Design principles',
    '',
    '1. **Stands alone.** Body one.',
    '2. **Captured** Body two.',
    '',
    '## Further reading',
    '',
    '- [Manifesto](/docs/manifesto): why.',
  ]
    .join('\n')
    .replace(replace[0], replace[1])
}

describe('parseArchitecture', () => {
  it('reads the root architecture document without a missing part', () => {
    expect(() => parseArchitecture(SOURCE)).not.toThrow()
  })

  it('finds a subsection for every product in the root document', () => {
    expect(PRODUCTS.map((product) => parseArchitecture(SOURCE).products.entries[product.id].body.length > 0)).not.toContain(false)
  })

  it('takes the opening paragraph as the lead', () => {
    expect(parseArchitecture(fixture()).lead).toBe('Lead sentence.')
  })

  it('takes the paragraphs on either side of the table, leaving the table out', () => {
    const { intro, libraries } = parseArchitecture(fixture()).products

    expect({ intro, libraries }).toEqual({ intro: 'Intro.', libraries: 'Libraries note.' })
  })

  it('addresses each product subsection by the anchor the page renders', () => {
    expect(parseArchitecture(fixture()).products.entries.forge).toEqual({ title: 'Forge', anchor: 'forge', body: 'Forge body.' })
  })

  it('reads each principle with its title and body, with or without a closing stop in the title', () => {
    expect(parseArchitecture(fixture()).principles.items).toEqual([
      { title: 'Stands alone', body: 'Body one.' },
      { title: 'Captured', body: 'Body two.' },
    ])
  })

  it('reads each further reading entry', () => {
    expect(parseArchitecture(fixture()).reading.items).toEqual([{ label: 'Manifesto', href: '/docs/manifesto', description: 'why.' }])
  })

  it('keeps every paragraph of the belonging section', () => {
    expect(parseArchitecture(fixture()).belonging.paragraphs).toEqual(['First.', 'Second.'])
  })

  it('refuses a document whose section heading was renamed', () => {
    expect(() => parseArchitecture(fixture(['## Design principles', '## Principles']))).toThrow('#design-principles')
  })

  it('refuses a document missing a product subsection', () => {
    expect(() => parseArchitecture(fixture(['### Forge', '### Git host']))).toThrow('Forge')
  })

  it('refuses a document with no title', () => {
    expect(() => parseArchitecture(fixture(['# Title', '']))).toThrow('title')
  })

  it('refuses a products section with no paragraph after the table', () => {
    expect(() => parseArchitecture(fixture(['Libraries note.', '']))).toThrow('paragraph 2')
  })
})

describe('mapRows', () => {
  it('reads a row label, its link and every linked package in order', () => {
    expect(mapRows(['| [Forge](/f/) | [`@hyperfrontend/forge`](/a/) | [`@hyperfrontend/server`](/b/) |'])).toEqual([
      {
        label: 'Forge',
        href: '/f/',
        packages: [
          { name: '@hyperfrontend/forge', href: '/a/' },
          { name: '@hyperfrontend/server', href: '/b/' },
        ],
      },
    ])
  })

  it('skips the header and divider rows', () => {
    expect(mapRows(['| Product | Start with |', '| --- | --- |'])).toEqual([])
  })
})
