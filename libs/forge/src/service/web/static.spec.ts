import { createHash } from 'node:crypto'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { SETTINGS, startForge } from '../__test-utils__/service'
import { DEFAULT_ROBOTS, DEFAULT_STYLESHEET } from './static'

describe('the static answers', () => {
  const temp = useTempDir()

  it('tells crawlers to keep out of the routes of bytes, diffs and Git when the settings say nothing', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/robots.txt')
    await forge.stop()
    expect(answer.body).toBe(DEFAULT_ROBOTS)
  })

  it('keeps every crawler out of the space of the instance by default', () => {
    expect(DEFAULT_ROBOTS.split(/\r?\n/).slice(0, 2)).toEqual(['User-agent: *', 'Disallow: /-/'])
  })

  it('serves the text of the settings in place of its own', async () => {
    const forge = await startForge({
      dataDir: temp.path,
      settings: { ...SETTINGS, site: { name: 'Spec Forge', robots: 'User-agent: *\nAllow: /\n' } },
    })
    const answer = await forge.send('GET', '/robots.txt')
    await forge.stop()
    expect(answer.body).toBe('User-agent: *\nAllow: /\n')
  })

  it('serves the text for crawlers as plain text any cache may keep for a day', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/robots.txt')
    await forge.stop()
    expect([answer.status, answer.headers.get('content-type'), answer.headers.get('cache-control')]).toEqual([
      200,
      'text/plain; charset=utf-8',
      'public, max-age=86400',
    ])
  })

  it('serves its own stylesheet when the instance was given none', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/forge.css')
    await forge.stop()
    expect(answer.body).toBe(DEFAULT_STYLESHEET)
  })

  it('serves the stylesheet the instance was given in place of its own', async () => {
    const forge = await startForge({ dataDir: temp.path, options: { stylesheet: 'body{color:teal}' } })
    const answer = await forge.send('GET', '/-/forge.css')
    await forge.stop()
    expect(answer.body).toBe('body{color:teal}')
  })

  it('serves the stylesheet as CSS any cache may keep for a day', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/forge.css')
    await forge.stop()
    expect([answer.status, answer.headers.get('content-type'), answer.headers.get('cache-control')]).toEqual([
      200,
      'text/css; charset=utf-8',
      'public, max-age=86400',
    ])
  })

  it('tags the stylesheet with its SHA-256', async () => {
    const forge = await startForge({ dataDir: temp.path, options: { stylesheet: 'body{color:teal}' } })
    const answer = await forge.send('GET', '/-/forge.css')
    await forge.stop()
    expect(answer.headers.get('etag')).toBe(`"${createHash('sha256').update('body{color:teal}').digest('hex')}"`)
  })

  it('links the stylesheet from every page', async () => {
    const forge = await startForge({ dataDir: temp.path })
    const answer = await forge.send('GET', '/')
    await forge.stop()
    expect(answer.body).toContain('<link rel="stylesheet" href="/-/forge.css">')
  })

  it('writes the links of the settings in the footer of a page', async () => {
    const forge = await startForge({
      dataDir: temp.path,
      settings: { ...SETTINGS, site: { name: 'Spec Forge', links: [{ label: 'Terms & more', href: 'https://example.com/terms' }] } },
    })
    const answer = await forge.send('GET', '/')
    await forge.stop()
    expect(answer.body).toContain('<footer class="site"><a href="https://example.com/terms">Terms &amp; more</a></footer>')
  })
})
