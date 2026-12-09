import type { Running } from './__test-utils__/run'
import type { OperatorDeps } from './operator'
import { after, before } from 'node:test'
import { describe, expect, it } from '@hyperfrontend/testing'
import { KEYS, runShield, SETTINGS } from './__test-utils__/run'
import { runOperator } from './operator'

/** What one run of the command did. */
interface Ran {
  /** Its exit code. */
  readonly code: number
  /** The lines it wrote. */
  readonly lines: readonly string[]
}

/**
 * Runs the command against a shield, or a stand-in for one.
 *
 * @param argv - The arguments after `operator`.
 * @param overrides - What the run changes: the environment, the settings or the transport.
 * @returns The exit code and the lines.
 */
const operate = async (argv: readonly string[], overrides: Partial<OperatorDeps>): Promise<Ran> => {
  const lines: string[] = []
  const code = await runOperator(argv, {
    settings: SETTINGS,
    env: {},
    fetch: (url, call) => fetch(url, call),
    write: (line) => lines.push(line),
    ...overrides,
  })
  return { code, lines }
}

describe('runOperator: mistakes', () => {
  it('refuses settings that name no operator', async () => {
    expect(
      (await operate(['list'], { settings: { ...SETTINGS, callers: [] }, env: { SHIELD_KEY_OPERATOR: KEYS.operator } })).lines[0]
    ).toBe('the settings name no operator')
  })

  it("refuses to run without the operator's key", async () => {
    expect(await operate(['list'], { env: {} })).toEqual(
      expect.objectContaining({ code: 64, lines: expect.arrayContaining(["the operator's key is not in SHIELD_KEY_OPERATOR"]) })
    )
  })

  it('refuses an empty key', async () => {
    expect((await operate(['list'], { env: { SHIELD_KEY_OPERATOR: '' } })).code).toBe(64)
  })

  it('refuses a run without a command', async () => {
    expect((await operate([], { env: { SHIELD_KEY_OPERATOR: KEYS.operator } })).lines[0]).toBe('no command was given')
  })

  it('refuses an unknown command', async () => {
    expect((await operate(['ban'], { env: { SHIELD_KEY_OPERATOR: KEYS.operator } })).lines[0]).toBe('"ban" is no command')
  })

  it('refuses a range that does not read', async () => {
    expect((await operate(['show', 'nonsense'], { env: { SHIELD_KEY_OPERATOR: KEYS.operator } })).lines[0]).toBe('"nonsense" is no range')
  })

  it('refuses a length that does not read', async () => {
    expect(
      (await operate(['exclude', '203.0.113.7', 'manual.abuse', '--for', 'a week'], { env: { SHIELD_KEY_OPERATOR: KEYS.operator } }))
        .lines[0]
    ).toBe('"a week" is no length: write a number and m, h or d')
  })

  it('says when the shield cannot be reached', async () => {
    const unreachable = async (): Promise<Response> => Promise.reject(new Error('connect ECONNREFUSED'))
    expect(await operate(['list'], { env: { SHIELD_KEY_OPERATOR: KEYS.operator }, fetch: unreachable })).toEqual({
      code: 1,
      lines: ['the shield could not be reached: connect ECONNREFUSED'],
    })
  })

  it('says what was thrown when it is no error', async () => {
    const unreachable = async (): Promise<Response> => Promise.reject('down')
    expect((await operate(['list'], { env: { SHIELD_KEY_OPERATOR: KEYS.operator }, fetch: unreachable })).lines).toEqual([
      'the shield could not be reached: down',
    ])
  })

  it('passes on an answer without a body', async () => {
    const empty = async (): Promise<Response> => new Response(null, { status: 503 })
    expect((await operate(['list'], { env: { SHIELD_KEY_OPERATOR: KEYS.operator }, fetch: empty })).lines).toEqual([
      'the shield answered 503: {"message":""}',
    ])
  })

  it('calls port 8080 when the environment names none', async () => {
    const urls: string[] = []
    const recording = async (url: string): Promise<Response> => {
      urls.push(url)
      return new Response('{"exclusions":[]}', { status: 500 })
    }
    await operate(['list'], { env: { SHIELD_KEY_OPERATOR: KEYS.operator }, fetch: recording })
    expect(urls).toEqual(['http://127.0.0.1:8080/v1/exclusions'])
  })
})

describe('runOperator: against a shield', () => {
  let shield: Running
  let env: Record<string, string>
  let refused: Record<string, string>

  before(async () => {
    shield = await runShield()
    const port = new URL(shield.origin).port
    env = { PORT: port, SHIELD_KEY_OPERATOR: KEYS.operator }
    refused = { PORT: port, SHIELD_KEY_OPERATOR: 'a-key-the-shield-does-not-know-of-32-chars' }
  })

  after(async () => {
    await shield.stop()
  })

  it('excludes an address and prints why', async () => {
    expect((await operate(['exclude', '203.0.113.7', 'manual.abuse', '--note', 'scraping'], { env })).lines[0]).toContain(
      '203.0.113.7/32 is excluded indefinitely'
    )
  })

  it('excludes an IPv6 address by its /64 for a length', async () => {
    expect((await operate(['exclude', '2001:db8:1:2::9', 'manual.review', '--for', '7d'], { env })).lines[0]).toContain(
      '2001:db8:1:2::/64 is excluded until'
    )
  })

  it('excludes a network indefinitely when told so', async () => {
    expect((await operate(['exclude', '203.0.114.0/24', 'manual.review', '--indefinite'], { env })).lines[0]).toContain(
      'excluded indefinitely'
    )
  })

  it('lists the exclusions in force', async () => {
    await operate(['exclude', '203.0.115.7', 'manual.abuse'], { env })
    const ran = await operate(['list'], { env })
    expect(ran.lines[ran.lines.length - 1]).toMatch(/^\d+ exclusions in force$/)
  })

  it('shows an excluded and allowed range with its history', async () => {
    await operate(['exclude', '203.0.116.7', 'manual.abuse'], { env })
    await operate(['allow', '203.0.116.7', 'allow.partner'], { env })
    const ran = await operate(['show', '203.0.116.7'], { env })
    expect(ran.lines.slice(1, 2).concat(ran.lines.slice(2).map((line) => line.trim().split(' ')[3] as string))).toEqual([
      '203.0.116.7/32 is allowed: allow.partner',
      'allowance.granted',
      'exclusion.ordered',
    ])
  })

  it('shows a range it does not exclude', async () => {
    expect((await operate(['show', '203.0.117.7'], { env })).lines).toEqual(['203.0.117.7/32 is not excluded'])
  })

  it('lifts an exclusion', async () => {
    await operate(['exclude', '203.0.118.7', 'manual.abuse'], { env })
    expect(await operate(['lift', '203.0.118.7', 'lift.mistake'], { env })).toEqual({
      code: 0,
      lines: ['203.0.118.7/32 is no longer excluded'],
    })
  })

  it('allows a network', async () => {
    expect(await operate(['allow', '198.51.100.0/24', 'allow.ci', '--note', 'the runners'], { env })).toEqual({
      code: 0,
      lines: ['198.51.100.0/24 is allowed: allow.ci'],
    })
  })

  it('lists the allowances with their notes', async () => {
    await operate(['allow', '198.51.101.0/24', 'allow.ci', '--note', 'the runners'], { env })
    expect(
      (await operate(['allowances'], { env })).lines.some(
        (line) => line.startsWith('198.51.101.0/24 allowed since') && line.endsWith('allow.ci (the runners)')
      )
    ).toBe(true)
  })

  it('withdraws an allowance', async () => {
    await operate(['allow', '198.51.102.0/24', 'allow.ci'], { env })
    expect(await operate(['disallow', '198.51.102.0/24', 'lift.resolved'], { env })).toEqual({
      code: 0,
      lines: ['198.51.102.0/24 is no longer allowed'],
    })
  })

  it('lists the reasons with their kinds', async () => {
    const lines = (await operate(['reasons'], { env })).lines
    expect([lines.find((line) => line.startsWith('scan.wordpress')), lines.find((line) => line.startsWith('allow.ci'))]).toEqual([
      'scan.wordpress (exclude, definite): Asked for a WordPress path. No service here runs WordPress.',
      'allow.ci (allow): Is our continuous integration. Our pipeline must always reach the services.',
    ])
  })

  it('lists the decisions and how to read on', async () => {
    const offences = Array.from({ length: 51 }, (_, index) => ({
      address: `11.0.1.${index + 1}`,
      code: 'scan.php',
      evidence: { method: 'GET', path: '/x.php' },
    }))
    await shield.send('/v1/offences', { method: 'POST', key: 'statistics', body: { offences } })
    const lines = (await operate(['decisions'], { env })).lines
    expect([lines[0]?.split(' ').slice(3, 8).join(' '), lines[lines.length - 1]?.startsWith('more: decisions --after ')]).toEqual([
      'exclusion.added 11.0.1.51/32 by the shield:',
      true,
    ])
  })

  it('reads on from a cursor', async () => {
    const first = (await operate(['decisions'], { env })).lines
    const cursor = (first[first.length - 1] as string).slice('more: decisions --after '.length)
    expect((await operate(['decisions', '--after', cursor], { env })).code).toBe(0)
  })

  it('names the operator as who decided', async () => {
    await operate(['exclude', '203.0.119.7', 'manual.abuse'], { env })
    expect((await operate(['decisions'], { env })).lines[0]).toContain('exclusion.ordered 203.0.119.7/32 by operator')
  })

  it('writes a decision without a target with a dash', async () => {
    await shield.stores.audit.append('hyperfrontend', { action: 'shield.note', actor: null, target: null, detail: {} })
    expect((await operate(['decisions'], { env })).lines[0]).toContain('shield.note - by the shield')
  })

  it.each([
    ['list', ['list']],
    ['allowances', ['allowances']],
    ['decisions', ['decisions']],
    ['show', ['show', '203.0.113.7']],
    ['exclude', ['exclude', '203.0.113.7', 'manual.abuse']],
    ['allow', ['allow', '203.0.113.7', 'allow.ci']],
    ['reasons', ['reasons']],
  ])('passes on a refusal of %s', async (_name, argv) => {
    expect((await operate(argv, { env: refused })).lines[0]).toMatch(/^the shield answered 401: /)
  })

  it('passes on a refusal of the reasons a list reads', async () => {
    const answering = async (url: string): Promise<Response> =>
      url.endsWith('/v1/exclusions')
        ? new Response('{"exclusions":[]}', { headers: { 'content-type': 'application/json' } })
        : new Response('down', { status: 503 })
    expect((await operate(['list'], { env, fetch: answering })).lines).toEqual(['the shield answered 503: {"message":"down"}'])
  })

  it('passes on a lift of what it does not exclude', async () => {
    expect(await operate(['lift', '203.0.120.7', 'lift.mistake'], { env })).toEqual({
      code: 1,
      lines: ['the shield answered 404: {"lifted":false}'],
    })
  })

  it('passes on a withdrawal of what it does not allow', async () => {
    expect(await operate(['disallow', '203.0.120.7', 'lift.resolved'], { env })).toEqual({
      code: 1,
      lines: ['the shield answered 404: {"withdrawn":false}'],
    })
  })

  it('takes an option without a value as empty', async () => {
    expect((await operate(['exclude', '203.0.121.7', 'manual.abuse', '--note'], { env })).code).toBe(0)
  })
})
