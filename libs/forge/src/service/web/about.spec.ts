import type { ForgeSite } from '../settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { SETTINGS, startForge } from '../__test-utils__/service'
import { FORGE_DOCUMENTATION } from './about'

describe('the About page', () => {
  const temp = useTempDir()

  /**
   * Starts an instance that names itself as given, reads its About page as nobody, and stops it.
   *
   * @param site - How the instance names itself, over a plain name.
   * @returns The page's HTML.
   */
  const about = async (site: Partial<ForgeSite> = {}): Promise<string> => {
    const forge = await startForge({ dataDir: temp.path, settings: { ...SETTINGS, site: { name: 'Spec Forge', ...site } } })
    const answer = await forge.send('GET', '/-/about')
    await forge.stop()
    return answer.body
  }

  /**
   * Reads what a page says under one of its headings, up to the next.
   *
   * @param html - The page's HTML.
   * @param heading - The heading's text.
   * @returns The markup between the two headings, without its line breaks.
   */
  const under = (html: string, heading: string): string => (html.split(`<h2>${heading}</h2>`)[1] ?? '').split('<h2>')[0]?.trim() ?? ''

  it('says who runs the instance, what software it is and what the marks beside people are, each under its own heading', async () => {
    expect([...(await about()).matchAll(/<h2>([^<]*)<\/h2>/g)].map((match) => match[1])).toEqual([
      'Who runs it',
      'The software',
      'The marks beside people',
    ])
  })

  it('names nobody, and links nowhere, where the settings do not say who runs the instance', async () => {
    expect(under(await about(), 'Who runs it')).toMatch(/^<p>[^<]*Spec Forge[^<]*<\/p>$/)
  })

  it('names whoever runs the instance in their own words, as text', async () => {
    const who = under(await about({ operator: { name: `Ops <team> & "co"` } }), 'Who runs it')
    expect([who.includes('Ops &lt;team&gt; &amp; &quot;co&quot;'), who.includes('<a ')]).toEqual([true, false])
  })

  it('links whoever runs the instance where they gave an address', async () => {
    expect(under(await about({ operator: { name: 'Ops <team>', href: 'https://ops.example/?a=1&b=2' } }), 'Who runs it')).toContain(
      '<a href="https://ops.example/?a=1&amp;b=2">Ops &lt;team&gt;</a>'
    )
  })

  it("lists the instance's links under who runs it, in the order of the settings", async () => {
    const links = [
      { label: 'Terms & conditions', href: 'https://policy.example/terms?a=1&b=2' },
      { label: 'Privacy <policy>', href: 'https://policy.example/privacy' },
    ]
    expect(under(await about({ links }), 'Who runs it')).toContain(
      '<ul><li><a href="https://policy.example/terms?a=1&amp;b=2">Terms &amp; conditions</a></li><li><a href="https://policy.example/privacy">Privacy &lt;policy&gt;</a></li></ul>'
    )
  })

  it('writes no list where the instance has no link', async () => {
    expect(under(await about({ links: [] }), 'Who runs it')).not.toContain('<ul>')
  })

  it("opens with the instance's own line about itself", async () => {
    expect(await about({ intro: 'Code <for> everyone & all' })).toContain(
      '<h1>About Spec Forge</h1>\n<p class="lede">Code &lt;for&gt; everyone &amp; all</p>'
    )
  })

  it('opens with no such line where the instance has none', async () => {
    expect(await about()).not.toContain('class="lede"')
  })

  it("writes the instance's name as text in the heading and the title", async () => {
    const html = await about({ name: "R&D <Forge> 'one'" })
    expect([
      html.includes('<h1>About R&amp;D &lt;Forge&gt; &#39;one&#39;</h1>'),
      html.includes('<title>About · R&amp;D &lt;Forge&gt; &#39;one&#39;</title>'),
      html.includes('<Forge>'),
    ]).toEqual([true, true, false])
  })

  it('points to the documentation of the software, and names the software nowhere else on the page as a link', async () => {
    expect([...under(await about(), 'The software').matchAll(/<a href="([^"]*)">/g)].map((match) => match[1])).toEqual([
      FORGE_DOCUMENTATION,
    ])
  })

  it('keeps the documentation at the address of the library', () => {
    expect(FORGE_DOCUMENTATION).toBe('https://www.hyperfrontend.dev/docs/libraries/forge/')
  })
})
