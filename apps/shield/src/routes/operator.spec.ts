import type { Running } from '../__test-utils__/run'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { runShield } from '../__test-utils__/run'

/** An exclusion as the routes answer it, as much of it as the specs read. */
interface Answered {
  /** The exclusion. */
  readonly exclusion: { readonly range: string; readonly until: number | null } | null
  /** Its explanation. */
  readonly explanation: string | null
}

describe('operator routes', () => {
  let shield: Running

  before(async () => {
    shield = await runShield()
  })

  after(async () => {
    await shield.stop()
  })

  it('excludes a range by order and explains it', async () => {
    const answer = await shield.send('/v1/exclusions/203.0.113.0/24', {
      method: 'PUT',
      key: 'operator',
      body: { codes: ['manual.abuse'], note: 'scraping' },
    })
    expect((answer.body as Answered).explanation).toContain('203.0.113.0/24 is excluded indefinitely')
  })

  it('excludes for the length ordered', async () => {
    const answer = await shield.send('/v1/exclusions/203.0.114.0/24', {
      method: 'PUT',
      key: 'operator',
      body: { codes: ['manual.review'], forMs: 3600000 },
    })
    expect((answer.body as Answered).exclusion?.until).toBe(shield.clock.now + 3600000)
  })

  it('excludes indefinitely when ordered so', async () => {
    const answer = await shield.send('/v1/exclusions/2001:db8:1:2::/64', {
      method: 'PUT',
      key: 'operator',
      body: { codes: ['manual.review'], forMs: null },
    })
    expect((answer.body as Answered).exclusion?.until).toBeNull()
  })

  it('explains a range with its history', async () => {
    await shield.send('/v1/exclusions/203.0.115.0/24', { method: 'PUT', key: 'operator', body: { codes: ['manual.abuse'] } })
    const body = (await shield.send('/v1/exclusions/203.0.115.0/24', { key: 'operator' })).body as {
      history: { action: string }[]
      allowance: unknown
    }
    expect({ actions: body.history.map((record) => record.action), allowance: body.allowance }).toEqual({
      actions: ['exclusion.ordered'],
      allowance: null,
    })
  })

  it('explains a range it does not exclude as such', async () => {
    expect((await shield.send('/v1/exclusions/203.0.116.0/24', { key: 'operator' })).body).toEqual({
      exclusion: null,
      explanation: null,
      allowance: null,
      history: [],
    })
  })

  it('lifts an exclusion', async () => {
    await shield.send('/v1/exclusions/203.0.117.0/24', { method: 'PUT', key: 'operator', body: { codes: ['manual.abuse'] } })
    expect(
      (await shield.send('/v1/exclusions/203.0.117.0/24', { method: 'DELETE', key: 'operator', body: { codes: ['lift.mistake'] } })).body
    ).toEqual({ lifted: true })
  })

  it('answers 404 to a lift of a range it does not exclude', async () => {
    expect(
      (await shield.send('/v1/exclusions/203.0.118.0/24', { method: 'DELETE', key: 'operator', body: { codes: ['lift.mistake'] } })).status
    ).toBe(404)
  })

  it('allows a range and lists it', async () => {
    await shield.send('/v1/allowances/198.51.100.0/24', {
      method: 'PUT',
      key: 'operator',
      body: { codes: ['allow.ci'], note: 'the runners' },
    })
    const listed = (await shield.send('/v1/allowances', { key: 'operator' })).body as { allowances: { range: string }[] }
    expect(listed.allowances.map((allowance) => allowance.range)).toContain('198.51.100.0/24')
  })

  it('answers the allowance it granted', async () => {
    const answer = await shield.send('/v1/allowances/198.51.101.0/24', {
      method: 'PUT',
      key: 'operator',
      body: { codes: ['allow.partner'] },
    })
    expect((answer.body as { allowance: { range: string } }).allowance.range).toBe('198.51.101.0/24')
  })

  it('withdraws an allowance', async () => {
    await shield.send('/v1/allowances/198.51.102.0/24', { method: 'PUT', key: 'operator', body: { codes: ['allow.ci'] } })
    expect(
      (await shield.send('/v1/allowances/198.51.102.0/24', { method: 'DELETE', key: 'operator', body: { codes: ['lift.resolved'] } })).body
    ).toEqual({ withdrawn: true })
  })

  it('answers 404 to a withdrawal of a range it does not allow', async () => {
    expect(
      (await shield.send('/v1/allowances/198.51.103.0/24', { method: 'DELETE', key: 'operator', body: { codes: ['lift.resolved'] } }))
        .status
    ).toBe(404)
  })

  it('lists the decisions, newest first', async () => {
    await shield.send('/v1/exclusions/203.0.119.0/24', { method: 'PUT', key: 'operator', body: { codes: ['manual.abuse'] } })
    const body = (await shield.send('/v1/decisions', { key: 'operator' })).body as { decisions: { target: string }[] }
    expect(body.decisions[0]?.target).toBe('203.0.119.0/24')
  })

  it('refuses a consumer', async () => {
    expect(
      (await shield.send('/v1/exclusions/203.0.113.0/24', { method: 'PUT', key: 'statistics', body: { codes: ['manual.abuse'] } })).status
    ).toBe(403)
  })

  it.each([
    ['that does not parse', '/v1/exclusions/nonsense/24'],
    ['wider than a /16', '/v1/exclusions/11.0.0.0/8'],
    ['wider than a /32 of IPv6', '/v1/exclusions/2001:db8::/16'],
    ['that is not public', '/v1/exclusions/10.0.0.0/24'],
  ])('refuses a range %s', async (_name, path) => {
    expect((await shield.send(path, { method: 'PUT', key: 'operator', body: { codes: ['manual.abuse'] } })).status).toBe(400)
  })

  it.each([
    ['no object', null],
    ['no codes', {}],
    ['no code', { codes: [] }],
    ['too many codes', { codes: Array.from({ length: 9 }, () => 'manual.abuse') }],
    ['a code of another kind', { codes: ['allow.ci'] }],
    ['a code that is no text', { codes: [7] }],
    ['a length too short', { codes: ['manual.abuse'], forMs: 1000 }],
    ['a length too long', { codes: ['manual.abuse'], forMs: 2592000001 }],
    ['a length that is no integer', { codes: ['manual.abuse'], forMs: 'a day' }],
    ['a note too long', { codes: ['manual.abuse'], note: 'x'.repeat(201) }],
    ['a note that is no text', { codes: ['manual.abuse'], note: 7 }],
  ])('refuses an order with %s', async (_name, body) => {
    expect((await shield.send('/v1/exclusions/203.0.120.0/24', { method: 'PUT', key: 'operator', body })).status).toBe(400)
  })
})

describe('operator routes: paging the decisions', () => {
  it('pages the decisions past fifty', async () => {
    const shield = await runShield()
    const offences = Array.from({ length: 51 }, (_, index) => ({
      address: `11.0.0.${index + 1}`,
      code: 'scan.php',
      evidence: { method: 'GET', path: '/x.php' },
    }))
    await shield.send('/v1/offences', { method: 'POST', key: 'statistics', body: { offences } })
    const first = (await shield.send('/v1/decisions', { key: 'operator' })).body as { after: string }
    const next = (await shield.send(`/v1/decisions?after=${encodeURIComponent(first.after)}`, { key: 'operator' })).body as {
      decisions: unknown[]
      after?: string
    }
    await shield.stop()
    expect({ count: next.decisions.length, more: next.after }).toEqual({ count: 1, more: undefined })
  })
})
