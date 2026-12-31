import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { entries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { ARCHITECTURE_ROUTE, forwardedArchitectureHref, RETIRED_ARCHITECTURE_ANCHORS } from './architecture-anchors'
import { extractMarkdownSections } from './slug'

const WORKSPACE_ROOT = resolve(process.cwd(), '../..')

/** The source each forwarding destination is rendered from. */
const SOURCES: Record<string, string> = {
  [ARCHITECTURE_ROUTE]: 'ARCHITECTURE.md',
  '/docs/libraries/features/architecture': 'libs/features/ARCHITECTURE.md',
  '/docs/libraries/nexus/architecture': 'libs/nexus/ARCHITECTURE.md',
  '/docs/libraries/network-protocol/architecture': 'libs/network-protocol/ARCHITECTURE.md',
  '/docs/libraries/cryptography': 'libs/cryptography/README.md',
  '/docs/manifesto': 'MANIFESTO.md',
}

/**
 * The anchors a document's rendered page carries.
 *
 * @param route - Site-relative route the document is published at
 * @returns Its section anchors, or an empty list for a route with no known source
 */
function anchorsOf(route: string): string[] {
  const source = SOURCES[route]
  if (source === undefined) return []
  return extractMarkdownSections(readFileSync(join(WORKSPACE_ROOT, source), 'utf-8')).map((section) => section.anchor)
}

const DESTINATIONS = entries(RETIRED_ARCHITECTURE_ANCHORS)

describe('RETIRED_ARCHITECTURE_ANCHORS', () => {
  it('forwards only to documents whose source is known', () => {
    expect(DESTINATIONS.filter(([, destination]) => SOURCES[destination.route] === undefined)).toEqual([])
  })

  it('forwards only to anchors the destination document carries', () => {
    const missing = DESTINATIONS.filter(
      ([, destination]) => destination.anchor !== undefined && !anchorsOf(destination.route).includes(destination.anchor)
    )

    expect(missing).toEqual([])
  })

  it('never forwards an anchor the architecture page still carries', () => {
    const live = anchorsOf(ARCHITECTURE_ROUTE)

    expect(DESTINATIONS.filter(([anchor]) => live.includes(anchor)).map(([anchor]) => anchor)).toEqual([])
  })
})

describe('forwardedArchitectureHref', () => {
  it('forwards a retired anchor to the section that replaced it', () => {
    expect(forwardedArchitectureHref('#runtime-flow')).toBe('/docs/libraries/features/architecture#opening-a-session')
  })

  it('forwards to the whole document when no one section replaced it', () => {
    expect(forwardedArchitectureHref('#broker-channel-model')).toBe('/docs/libraries/nexus/architecture')
  })

  it('accepts a hash without its leading mark', () => {
    expect(forwardedArchitectureHref('connection-protocol')).toBe('/docs/libraries/nexus/architecture#the-handshake')
  })

  it('leaves a live anchor of the page alone', () => {
    expect(forwardedArchitectureHref('#design-principles')).toBeNull()
  })

  it('leaves an inherited property name alone', () => {
    expect(forwardedArchitectureHref('#toString')).toBeNull()
  })

  it('leaves an empty hash alone', () => {
    expect(forwardedArchitectureHref('')).toBeNull()
  })
})
