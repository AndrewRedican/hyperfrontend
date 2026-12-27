import type { Exclusion } from '@hyperfrontend/server/shield'
import type { EdgeCall, EdgeRuleset } from './edge'
import type { EdgeSettings } from './settings'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { planRules, pushEdge } from './edge'

/**
 * Builds exclusions of public IPv4 addresses, newest first.
 *
 * @param count - How many.
 * @returns The exclusions.
 */
const excluded = (count: number): Exclusion[] =>
  Array.from({ length: count }, (_, index) => ({
    range: `11.${(index >> 16) & 255}.${(index >> 8) & 255}.${index & 255}/32`,
    reasons: [],
    since: count - index,
    until: null,
  }))

const FOREIGN = {
  id: 'rul_1',
  description: 'office',
  priority: 10,
  if: { attr: 'http.path', op: 'eq', value: '/x' },
  then: { action: 'allow' },
}

const TOKEN = 't'

const SETTINGS: EdgeSettings = {
  api: 'https://platform.test/graphql',
  environmentId: 'env',
  targets: [{ name: 'stats', serviceId: 'svc' }],
  ruleAllowance: 3,
  callsPerHour: 1000,
}

/** What a stand-in of the platform answers each call with. */
type Reply = (body: { query: string; variables: Record<string, unknown> }) => { status: number; body: unknown }

/**
 * Builds a stand-in of the platform's GraphQL endpoint.
 *
 * @param reply - What it answers each call with.
 * @param calls - Where each call is recorded.
 * @returns The transport.
 */
const platform =
  (reply: Reply, calls: { query: string; variables: Record<string, unknown> }[] = []) =>
  async (_url: string, call: EdgeCall): Promise<Response> => {
    const body = parse(call.body) as { query: string; variables: Record<string, unknown> }
    calls.push(body)
    const answer = reply(body)
    return new Response(stringify(answer.body), { status: answer.status })
  }

/**
 * Answers a read with some rules and a write with its id.
 *
 * @param edgeRules - The rules the read answers.
 * @returns The reply.
 */
const holding =
  (edgeRules: unknown): Reply =>
  (body) =>
    body.query.startsWith('query')
      ? { status: 200, body: { data: { serviceInstance: { edgeConfig: { edgeRules } } } } }
      : { status: 200, body: { data: { updateServiceEdgeRules: { id: 'e' } } } }

const signal = new AbortController().signal

/**
 * Pushes to one service through a transport and collects what the push wrote on the line of its turn.
 *
 * @param fetch - The transport.
 * @returns The line's annotations, the last value of each name.
 */
const lineOf = async (fetch: (url: string, call: EdgeCall) => Promise<Response>): Promise<Record<string, string>> => {
  const line: Record<string, string> = {}
  await pushEdge({ settings: SETTINGS, token: TOKEN, fetch }, excluded(1), signal, (name, value) => {
    line[name] = value
  }).catch(() => undefined)
  return line
}

describe('planRules', () => {
  it('blocks one list of addresses with one clause', () => {
    expect(planRules(null, excluded(1), 3).ruleset.rules).toEqual([
      {
        description: 'shield: excluded addresses, 1 of 1',
        priority: 1000,
        enabled: true,
        if: { attr: 'ipv4.src', op: 'in', value: ['11.0.0.0/32'] },
        then: { action: 'block', params: { status: 403 } },
      },
    ])
  })

  it('joins more than one list with or', () => {
    expect((planRules(null, excluded(65), 3).ruleset.rules[0]?.['if'] as { or: unknown[] }).or.length).toBe(2)
  })

  it('keeps the rules of others ahead of its own', () => {
    expect(
      planRules({ version: 1, rules: [FOREIGN, { ...FOREIGN, description: undefined, priority: 1200 }] }, excluded(1), 3).ruleset.rules.map(
        (rule) => rule.priority
      )
    ).toEqual([10, 1200, 1201])
  })

  it('replaces its own rules of before', () => {
    const before = planRules(null, excluded(3), 3).ruleset
    expect(planRules(before, excluded(1), 3).ruleset.rules.length).toBe(1)
  })

  it('takes no rule when the allowance has none left', () => {
    expect(planRules({ version: 1, rules: [FOREIGN] }, excluded(2), 1)).toEqual({
      ruleset: { version: 1, rules: [FOREIGN] },
      ranges: 0,
      left: 2,
    })
  })

  it('leaves out an IPv6 exclusion', () => {
    expect(planRules(null, [{ range: '2001:db8::/64', reasons: [], since: 0, until: null }], 3).ranges).toBe(0)
  })

  it('holds as many addresses as fit in the size bound', () => {
    const plan = planRules(null, excluded(4096), 3)
    expect({ fits: stringify(plan.ruleset).length <= 60000, cut: plan.left > 0, counted: plan.ranges + plan.left }).toEqual({
      fits: true,
      cut: true,
      counted: 4096,
    })
  })

  it('takes nothing when the rules of others fill the size bound', () => {
    const large = { ...FOREIGN, description: 'x'.repeat(61000) }
    expect(planRules({ version: 1, rules: [large] }, excluded(2), 3).ranges).toBe(0)
  })
})

describe('pushEdge', () => {
  it('writes the rules of a service that has none', async () => {
    const calls: { query: string; variables: Record<string, unknown> }[] = []
    await pushEdge({ settings: SETTINGS, token: TOKEN, fetch: platform(holding(null), calls) }, excluded(1), signal)
    expect(calls.map((call) => call.query.split(' ')[0])).toEqual(['query', 'mutation'])
  })

  it('reports what it wrote', async () => {
    expect(await pushEdge({ settings: SETTINGS, token: TOKEN, fetch: platform(holding(null)) }, excluded(2), signal)).toEqual([
      { name: 'stats', result: 'written', ranges: 2, left: 0 },
    ])
  })

  it('leaves rules that already say the same', async () => {
    const standing = planRules(null, excluded(2), 3).ruleset as EdgeRuleset
    const withIds = { version: 1, rules: standing.rules.map((rule, index) => ({ ...rule, id: `rul_${index}` })) }
    expect(await pushEdge({ settings: SETTINGS, token: TOKEN, fetch: platform(holding(withIds)) }, excluded(2), signal)).toEqual([
      { name: 'stats', result: 'same', ranges: 2, left: 0 },
    ])
  })

  it('writes a service the platform answers without an instance', async () => {
    const reply: Reply = (body) =>
      body.query.startsWith('query') ? { status: 200, body: { data: { serviceInstance: null } } } : { status: 200, body: { data: {} } }
    expect((await pushEdge({ settings: SETTINGS, token: TOKEN, fetch: platform(reply) }, excluded(1), signal))[0]?.result).toBe('written')
  })

  it('writes a service without an edge configuration', async () => {
    const reply: Reply = (body) =>
      body.query.startsWith('query')
        ? { status: 200, body: { data: { serviceInstance: { edgeConfig: null } } } }
        : { status: 200, body: { data: {} } }
    expect((await pushEdge({ settings: SETTINGS, token: TOKEN, fetch: platform(reply) }, excluded(1), signal))[0]?.result).toBe('written')
  })

  it('reads rules of another shape as none', async () => {
    expect(
      (await pushEdge({ settings: SETTINGS, token: TOKEN, fetch: platform(holding({ rules: 'x' })) }, excluded(1), signal))[0]?.result
    ).toBe('written')
  })

  it('fails after trying every service when one fails', async () => {
    const settings = { ...SETTINGS, targets: [{ name: 'down', serviceId: 'down' }, ...SETTINGS.targets] }
    const reply: Reply = (body) => (body.variables['serviceId'] === 'down' ? { status: 500, body: {} } : holding(null)(body))
    await expect(pushEdge({ settings, token: TOKEN, fetch: platform(reply) }, excluded(1), signal)).rejects.toThrow(
      'the edge rules of down could not be written'
    )
  })

  it('names every service that failed, each with its status, on the line of its turn', async () => {
    const settings = {
      ...SETTINGS,
      targets: [{ name: 'down', serviceId: 'down' }, ...SETTINGS.targets, { name: 'out', serviceId: 'down' }],
    }
    const reply: Reply = (body) => (body.variables['serviceId'] === 'down' ? { status: 500, body: {} } : holding(null)(body))
    const annotated: string[] = []
    await pushEdge({ settings, token: TOKEN, fetch: platform(reply) }, excluded(1), signal, (name, value) =>
      annotated.push(`${name}=${value}`)
    ).catch(() => undefined)
    expect(annotated).toEqual(['failed=down:500,out:500'])
  })

  it('says the status of a refusal that is not JSON', async () => {
    expect(await lineOf(async () => new Response('<html>Bad Gateway</html>', { status: 502 }))).toEqual({ failed: 'stats:502' })
  })

  it('says the name of what a 200 that is not JSON threw', async () => {
    expect(await lineOf(async () => new Response('<html></html>'))).toEqual({ failed: 'stats:SyntaxError' })
  })

  it('says the code of a fault of the transport', async () => {
    const fault = new TypeError('fetch failed', { cause: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) })
    expect(await lineOf(() => Promise.reject(fault))).toEqual({ failed: 'stats:ECONNRESET' })
  })

  it.each([
    ['the error the platform gave', { errors: [{ message: 'Not Authorized' }], data: null }, 'stats:Not Authorized'],
    ['the start of a long error', { errors: [{ message: 'x'.repeat(100) }], data: null }, `stats:${'x'.repeat(64)}`],
    ['that there were errors when the first has no message', { errors: [{}], data: null }, 'stats:errors'],
    ['that the answer had no data', { data: null }, 'stats:no-data'],
  ])('says %s', async (_title, body, failed) => {
    expect(await lineOf(platform(() => ({ status: 200, body })))).toEqual({ failed })
  })

  it('writes the allowance the platform states on the line of its turn', async () => {
    const headers = {
      'RateLimit-Policy': '"default";q=1000;w=3600',
      'X-RateLimit-Limit': '1000',
      'X-RateLimit-Remaining': '998',
      'X-RateLimit-Reset': '1798300800',
    }
    expect(await lineOf(async (url, call) => new Response((await platform(holding(null))(url, call)).body, { headers }))).toEqual({
      'rate-policy': '"default";q=1000;w=3600',
      'rate-limit': '1000',
      'rate-remaining': '998',
      'rate-reset': '1798300800',
    })
  })

  it('writes how long the platform says to wait beside the status', async () => {
    expect(await lineOf(async () => new Response('', { status: 429, headers: { 'Retry-After': '1800' } }))).toEqual({
      'retry-after': '1800',
      failed: 'stats:429',
    })
  })

  it('fails on an answer with errors', async () => {
    await expect(
      pushEdge(
        { settings: SETTINGS, token: TOKEN, fetch: platform(() => ({ status: 200, body: { errors: [{}], data: null } })) },
        [],
        signal
      )
    ).rejects.toThrow('stats')
  })

  it('fails on an answer without data', async () => {
    await expect(
      pushEdge({ settings: SETTINGS, token: TOKEN, fetch: platform(() => ({ status: 200, body: { data: null } })) }, [], signal)
    ).rejects.toThrow('stats')
  })

  it('sends the token as a project access token', async () => {
    const headers: Readonly<Record<string, string>>[] = []
    const fetch = async (_url: string, call: EdgeCall): Promise<Response> => {
      headers.push(call.headers)
      return new Response(stringify({ data: { serviceInstance: { edgeConfig: { edgeRules: null } } } }))
    }
    await pushEdge({ settings: SETTINGS, token: 'the-token', fetch }, [], signal)
    expect(headers).toEqual([{ 'Project-Access-Token': 'the-token', 'Content-Type': 'application/json' }])
  })
})
