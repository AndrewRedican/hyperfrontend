import type { BaseContext, ServiceRequest } from '@hyperfrontend/server'
import { describe, expect, it, jest, waitUntil } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { startForge } from './__test-utils__/service'
import { centralShield, recordingShield } from './__test-utils__/shield'
import { WAIT_MS } from './__test-utils__/wait'
import { forgeSignatures, judgePath, openForgeShield } from './shield'

/**
 * Builds a request and a context as a handler sees them, the context recording its annotations.
 *
 * @param path - The canonical path.
 * @param site - The `Sec-Fetch-Site` header, or none.
 * @returns The request, the context and the annotations made.
 */
function exchange(path: string, site?: string): { request: ServiceRequest; context: BaseContext; notes: Record<string, unknown> } {
  const notes: Record<string, unknown> = {}
  return {
    request: { method: 'GET', path, headers: site === undefined ? {} : { 'sec-fetch-site': site } } as unknown as ServiceRequest,
    context: {
      client: { address: '203.0.113.7' },
      annotate: (name: string, value: unknown) => void (notes[name] = value),
    } as unknown as BaseContext,
    notes,
  }
}

describe('openForgeShield', () => {
  const report = jest.fn()

  it('opens none for null', () => {
    expect(openForgeShield({ own: null, connection: undefined, tenant: 'acme', variables: undefined, report })).toEqual({
      shield: null,
      kind: 'none',
    })
  })

  it("calls the consumer's own once with the report", () => {
    const own = jest.fn(() => recordingShield())
    openForgeShield({ own, connection: undefined, tenant: 'acme', variables: undefined, report })
    expect(own.mock.calls).toEqual([[report]])
  })

  it('opens one in the process without the kernel variables', async () => {
    const opened = openForgeShield({
      own: undefined,
      connection: undefined,
      tenant: 'acme',
      variables: { SHIELD_ORIGIN: null, SHIELD_KEY: null },
      report,
    })
    await opened.shield?.close()
    expect({ kind: opened.kind, service: opened.shield?.service }).toEqual({ kind: 'local', service: 'acme' })
  })

  it('opens one in the process when the variables are not declared', async () => {
    const opened = openForgeShield({ own: undefined, connection: undefined, tenant: 'acme', variables: undefined, report })
    await opened.shield?.close()
    expect(opened.kind).toBe('local')
  })

  it('connects to a central shield under the tenant with both variables', async () => {
    const central = centralShield()
    const opened = openForgeShield({
      own: undefined,
      connection: { fetch: central.fetch },
      tenant: 'acme',
      variables: { SHIELD_ORIGIN: 'http://shield.internal:8080', SHIELD_KEY: { reveal: () => 'k'.repeat(32) } },
      report,
    })
    await waitUntil(() => central.calls.length > 0, { timeout: WAIT_MS })
    await opened.shield?.close()
    expect({ kind: opened.kind, url: central.calls[0]?.url }).toEqual({ kind: 'central', url: 'http://shield.internal:8080/v1/exclusions' })
  })
})

describe('forgeSignatures', () => {
  const signatures = forgeSignatures(['acme'])

  it('matches a scanner path outside every namespace', () => {
    expect(signatures.find((signature) => signature.matches(['wp-admin', 'a']))?.code).toBe('scan.wordpress')
  })

  it('never matches under a configured namespace', () => {
    expect(signatures.some((signature) => signature.matches(['acme', 'widgets', 'src', 'x.php']))).toBe(false)
  })

  it('matches under Forge s own space', () => {
    expect(signatures.some((signature) => signature.matches(['-', 'wp-login.php']))).toBe(true)
  })

  it('matches nothing for no segment', () => {
    expect(signatures.some((signature) => signature.matches([]))).toBe(false)
  })
})

describe('judgePath', () => {
  it('reports a scanner path under its code', () => {
    const shield = recordingShield()
    const { request, context, notes } = exchange('/.env')
    judgePath(shield, request, context)
    expect({ offences: shield.offences, notes }).toEqual({
      offences: [{ address: '203.0.113.7', code: 'scan.dotfile', method: 'GET', path: '/.env' }],
      notes: { tripwire: 'scan.dotfile' },
    })
  })

  it.each(['cross-site', 'same-site'])('reports nothing a browser marks %s', (site) => {
    const shield = recordingShield()
    const { request, context, notes } = exchange('/wp-login.php', site)
    judgePath(shield, request, context)
    expect({ offences: shield.offences, notes }).toEqual({ offences: [], notes: { tripwire: 'scan.wordpress', 'tripwire-reported': 'no' } })
  })

  it.each(['same-origin', 'none', 'anything'])('reports a request marked %s', (site) => {
    const shield = recordingShield()
    const { request, context } = exchange('/wp-login.php', site)
    judgePath(shield, request, context)
    expect(shield.offences).toHaveLength(1)
  })

  it('reports nothing for an ordinary path', () => {
    const shield = recordingShield()
    const { request, context, notes } = exchange('/unknown/widgets')
    judgePath(shield, request, context)
    expect({ offences: shield.offences, notes }).toEqual({ offences: [], notes: {} })
  })

  it('does nothing without a shield', () => {
    const { request, context, notes } = exchange('/.env')
    judgePath(null, request, context)
    expect(notes).toEqual({})
  })
})

describe('the shield of a running instance', () => {
  const temp = useTempDir()

  it('answers an excluded address a bare 403', async () => {
    const shield = recordingShield(['203.0.113.9'])
    const forge = await startForge({ dataDir: temp.path, env: { FORGE_TRUSTED_PROXY_HOPS: '1' }, options: { shield: () => shield } })
    const answer = await forge.send('GET', '/anything', { 'X-Forwarded-For': '203.0.113.9' })
    await forge.stop()
    expect({ status: answer.status, body: answer.body }).toEqual({ status: 403, body: '' })
  })

  it('reports an unrouted scanner path and answers the kernel 404', async () => {
    const shield = recordingShield()
    const forge = await startForge({ dataDir: temp.path, options: { shield: () => shield } })
    const answer = await forge.send('GET', '/wp-admin/a/b')
    await forge.stop()
    expect({ status: answer.status, codes: shield.offences.map((offence) => offence.code) }).toEqual({
      status: 404,
      codes: ['scan.wordpress'],
    })
  })

  it('reports nothing for a scanner-shaped path under a namespace', async () => {
    const shield = recordingShield()
    const forge = await startForge({ dataDir: temp.path, options: { shield: () => shield } })
    const answer = await forge.send('GET', '/acme/widgets/src/x.php')
    await forge.stop()
    expect({ status: answer.status, offences: shield.offences }).toEqual({ status: 404, offences: [] })
  })

  it('reports nothing a browser marks cross-site', async () => {
    const shield = recordingShield()
    const forge = await startForge({ dataDir: temp.path, options: { shield: () => shield } })
    await forge.send('GET', '/wp-login.php', { 'Sec-Fetch-Site': 'cross-site' })
    await forge.stop()
    expect(shield.offences).toEqual([])
  })

  it('closes the shield it opened when it stops', async () => {
    const shield = recordingShield()
    const forge = await startForge({ dataDir: temp.path, options: { shield: () => shield } })
    await forge.stop()
    expect(shield.closed.count).toBe(1)
  })

  it('sends a central shield the offences it took and closes it', async () => {
    const central = centralShield()
    const forge = await startForge({
      dataDir: temp.path,
      env: { SHIELD_ORIGIN: 'http://shield.internal:8080', SHIELD_KEY: 'k'.repeat(32), FORGE_TRUSTED_PROXY_HOPS: '1' },
      options: { shield: undefined, shieldConnection: { fetch: central.fetch } },
    })
    await forge.send('GET', '/wp-login.php', { 'X-Forwarded-For': '203.0.113.7' })
    await forge.stop()
    expect(central.calls.filter((call) => call.call.method === 'POST').map((call) => call.url)).toEqual([
      'http://shield.internal:8080/v1/offences',
    ])
  })
})
