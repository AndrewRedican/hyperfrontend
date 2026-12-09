import type { ShieldAnswer } from './connect'
import { describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { openShield } from './open'

const KEY = { reveal: () => 'k'.repeat(32) }

/**
 * Builds a transport that answers every call with an empty list and records the URLs it was asked.
 *
 * @param asked - Where the URLs go.
 * @returns The transport.
 */
const recorder =
  (asked: string[]) =>
  (url: string): Promise<ShieldAnswer> => {
    asked.push(url)
    return Promise.resolve({ status: 200, headers: { get: () => null }, text: () => Promise.resolve('{"schema":1,"exclusions":[]}') })
  }

describe('openShield', () => {
  it('connects to the central shield when an origin and a key are given', async () => {
    const asked: string[] = []
    const shield = openShield(
      { service: 'statistics', origin: 'http://shield.internal:8080', key: KEY },
      { fetch: recorder(asked), clock: handClock() }
    )
    await flushPromises()
    await shield.close()
    expect(asked).toEqual(['http://shield.internal:8080/v1/exclusions'])
  })

  it('keeps the exclusions in the process without an origin', () => {
    const shield = openShield({ service: 'statistics', origin: null, key: KEY })
    shield.report({ address: '203.0.113.7', code: 'scan.wordpress', method: 'GET', path: '/wp-login.php' })
    expect(shield.find('203.0.113.7')?.until).toBeNull()
  })

  it('keeps the exclusions in the process without a key', () => {
    const shield = openShield({ service: 'statistics', origin: 'http://shield.internal:8080', key: null })
    expect(shield.find('203.0.113.7')).toBeNull()
  })

  it('adds the reasons a service gives to its catalog', () => {
    const shield = openShield({
      service: 'forge',
      origin: null,
      key: null,
      reasons: [
        {
          code: 'scan.forge-probe',
          kind: 'exclude',
          title: 'Probed a repository',
          description: 'No repository there.',
          certainty: 'definite',
          windowMs: 86400000,
          after: null,
        },
      ],
    })
    expect(shield.catalog.find('scan.forge-probe')?.certainty).toBe('definite')
  })
})
