import { describe, expect, it } from '@hyperfrontend/testing'
import { drawBadge, escapeXml, textOn } from './draw'
import { MARKS } from './marks'

// note: the attributes every text of a badge carries after its colour and width
const FONT = 'font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle" lengthAdjust="spacing"'

describe('escapeXml', () => {
  it('writes each character XML gives meaning to as a reference', () => {
    expect(escapeXml(`"a" & <b> 'c'`)).toBe('&quot;a&quot; &amp; &lt;b&gt; &#39;c&#39;')
  })

  it('leaves any other text as it is', () => {
    expect(escapeXml('v3.0.6 ✓')).toBe('v3.0.6 ✓')
  })
})

describe('textOn', () => {
  it('writes white on a ground whose brightness is 0.69 or less', () => {
    expect(['#4b0', '#555', '#7db8ff', '#d8b800', '#939393', '#dfb317', '#97ca00'].map(textOn)).toEqual([
      '#fff',
      '#fff',
      '#fff',
      '#fff',
      '#fff',
      '#fff',
      '#fff',
    ])
  })

  it('writes dark grey on a ground brighter than 0.69', () => {
    expect(['#fff', '#ffff00', '#b0b0b0'].map(textOn)).toEqual(['#333', '#333', '#333'])
  })
})

describe('drawBadge', () => {
  it('draws two flat parts, each its text rounded up plus 10, with each text centred in its part', () => {
    expect(drawBadge({ label: 'stars', value: '12', ground: '#007ec6', mark: null }, 'plain')).toBe(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" width="62" height="20" role="img" aria-label="stars: 12"><title>stars: 12</title>',
        '<g shape-rendering="crispEdges"><rect width="38" height="20" fill="#555"/><rect x="38" width="24" height="20" fill="#007ec6"/></g>',
        `<text x="19" y="14" fill="#fff" textLength="27.1" ${FONT}>stars</text>`,
        `<text x="50" y="14" fill="#fff" textLength="13.99" ${FONT}>12</text></svg>`,
      ].join('')
    )
  })

  it('draws a mark 14 by 14 at x 5, y 3, and widens the label part by 17', () => {
    expect(drawBadge({ label: 'node', value: '>=18', ground: '#4b0', mark: 'node' }, 'plain')).toEqual(
      expect.stringContaining(
        `<rect width="55" height="20" fill="#555"/><rect x="55" width="42" height="20" fill="#4b0"/></g><svg x="5" y="3" width="14" height="14" viewBox="0 0 24 24"><path fill="whitesmoke" d="${MARKS.node}"/></svg><text x="36" y="14"`
      )
    )
  })

  it('draws a mark white in the dark look', () => {
    expect(drawBadge({ label: 'node', value: '>=18', ground: '#4b0', mark: 'node' }, 'dark')).toEqual(
      expect.stringContaining(`<path fill="white" d="${MARKS.node}"/>`)
    )
  })

  it('draws the label on the dark ground in the dark look', () => {
    expect(drawBadge({ label: 'stars', value: '12', ground: '#007ec6', mark: null }, 'dark')).toEqual(
      expect.stringContaining('<rect width="38" height="20" fill="#161b26"/>')
    )
  })

  it('writes the value in dark grey on a bright ground', () => {
    expect(drawBadge({ label: 'a', value: 'b', ground: '#fff', mark: null }, 'plain')).toEqual(
      expect.stringContaining(`fill="#333" textLength="6.85" ${FONT}>b</text>`)
    )
  })

  it('escapes every text it draws, in the title, the label and the content', () => {
    expect(drawBadge({ label: '<a>', value: '"&"', ground: '#4b0', mark: null }, 'plain')).toEqual(
      expect.stringMatching(
        /aria-label="&lt;a&gt;: &quot;&amp;&quot;">.*<title>&lt;a&gt;: &quot;&amp;&quot;<\/title>.*>&lt;a&gt;<\/text>.*>&quot;&amp;&quot;<\/text><\/svg>$/
      )
    )
  })
})
