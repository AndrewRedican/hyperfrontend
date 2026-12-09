import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runShield } from '../__test-utils__/run'

/**
 * Builds one offence a consumer sends.
 *
 * @param address - The client's address.
 * @param code - The reason code.
 * @returns The offence.
 */
const sent = (address: string, code = 'scan.wordpress') => ({
  address,
  code,
  at: 0,
  evidence: { method: 'GET', path: '/wp-login.php', service: 'pretended' },
})

describe('consumer routes', () => {
  let shield: Running

  before(async () => {
    shield = await runShield()
  })

  after(async () => {
    await shield.stop()
  })

  it('serves the list to a consumer', async () => {
    expect((await shield.send('/v1/exclusions', { key: 'statistics' })).body).toEqual({ schema: 1, exclusions: [] })
  })

  it('answers 304 to a consumer that holds the list', async () => {
    const first = await shield.send('/v1/exclusions', { key: 'statistics' })
    expect(
      (await shield.send('/v1/exclusions', { key: 'statistics', headers: { 'If-None-Match': first.headers.get('etag') as string } })).status
    ).toBe(304)
  })

  it('refuses a caller without a key', async () => {
    expect((await shield.send('/v1/exclusions')).status).toBe(401)
  })

  it('lists the reasons', async () => {
    const answer = await shield.send('/v1/reasons', { key: 'runs' })
    expect((answer.body as { reasons: { code: string }[] }).reasons.map((reason) => reason.code)).toContain('scan.wordpress')
  })

  it('decides on the offences a consumer reports', async () => {
    expect(
      (
        await shield.send('/v1/offences', {
          method: 'POST',
          key: 'statistics',
          body: { offences: [sent('203.0.113.7'), sent('203.0.113.7'), sent('10.0.0.1')] },
        })
      ).body
    ).toEqual({
      received: 3,
      outcomes: { excluded: 1, standing: 1, ignored: 1 },
    })
  })

  it('records an offence under the name of the caller key, whatever the body says', async () => {
    await shield.send('/v1/offences', { method: 'POST', key: 'runs', body: { offences: [sent('203.0.113.20')] } })
    const listed = (await shield.send('/v1/exclusions', { key: 'runs' })).body as {
      exclusions: { range: string; reasons: { evidence: { service: string } }[] }[]
    }
    expect(listed.exclusions.find((exclusion) => exclusion.range === '203.0.113.20/32')?.reasons[0]?.evidence.service).toBe('run-state')
  })

  it('refuses a report from the operator', async () => {
    expect((await shield.send('/v1/offences', { method: 'POST', key: 'operator', body: { offences: [sent('203.0.113.7')] } })).status).toBe(
      403
    )
  })

  it.each([
    ['no object', null],
    ['no offences', { offences: [] }],
    ['too many offences', { offences: Array.from({ length: 101 }, () => sent('203.0.113.7')) }],
    ['an offence without an address', { offences: [{ code: 'scan.php', evidence: { method: 'GET', path: '/' } }] }],
    ['an offence without a code', { offences: [{ address: '203.0.113.7', evidence: { method: 'GET', path: '/' } }] }],
    ['an offence without evidence', { offences: [{ address: '203.0.113.7', code: 'scan.php' }] }],
    ['an offence without a method', { offences: [{ address: '203.0.113.7', code: 'scan.php', evidence: { path: '/' } }] }],
    ['an offence without a path', { offences: [{ address: '203.0.113.7', code: 'scan.php', evidence: { method: 'GET' } }] }],
    ['an offence that is no object', { offences: [null] }],
  ])('refuses a report with %s', async (_name, body) => {
    expect((await shield.send('/v1/offences', { method: 'POST', key: 'statistics', body })).status).toBe(400)
  })
})

describe('consumer routes: the report limit', () => {
  it('refuses a consumer past 120 reports a minute', async () => {
    const shield = await runShield()
    const statuses: number[] = []
    for (let index = 0; index < 121; index += 1) {
      statuses.push(
        (await shield.send('/v1/offences', { method: 'POST', key: 'statistics', body: { offences: [sent('10.0.0.1')] } })).status
      )
    }
    await shield.stop()
    expect(statuses.slice(119)).toEqual([200, 429])
  })
})
