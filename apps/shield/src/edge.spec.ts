import type { Exclusion } from '@hyperfrontend/server/shield'
import type { EdgeCall, EdgeRuleset } from './edge'
import type { EdgeSettings } from './settings'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { edgeCredential, planRules, pushEdge } from './edge'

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

const ACCOUNT = { kind: 'account', token: 't' } as const

const SETTINGS: EdgeSettings = {
  api: 'https://platform.test/graphql',
  environmentId: 'env',
  targets: [{ name: 'stats', serviceId: 'svc' }],
  ruleAllowance: 3,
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
    await pushEdge({ settings: SETTINGS, credential: ACCOUNT, fetch: platform(holding(null), calls) }, excluded(1), signal)
    expect(calls.map((call) => call.query.split(' ')[0])).toEqual(['query', 'mutation'])
  })

  it('reports what it wrote', async () => {
    expect(await pushEdge({ settings: SETTINGS, credential: ACCOUNT, fetch: platform(holding(null)) }, excluded(2), signal)).toEqual([
      { name: 'stats', result: 'written', ranges: 2, left: 0 },
    ])
  })

  it('leaves rules that already say the same', async () => {
    const standing = planRules(null, excluded(2), 3).ruleset as EdgeRuleset
    const withIds = { version: 1, rules: standing.rules.map((rule, index) => ({ ...rule, id: `rul_${index}` })) }
    expect(await pushEdge({ settings: SETTINGS, credential: ACCOUNT, fetch: platform(holding(withIds)) }, excluded(2), signal)).toEqual([
      { name: 'stats', result: 'same', ranges: 2, left: 0 },
    ])
  })

  it('writes a service the platform answers without an instance', async () => {
    const reply: Reply = (body) =>
      body.query.startsWith('query') ? { status: 200, body: { data: { serviceInstance: null } } } : { status: 200, body: { data: {} } }
    expect((await pushEdge({ settings: SETTINGS, credential: ACCOUNT, fetch: platform(reply) }, excluded(1), signal))[0]?.result).toBe(
      'written'
    )
  })

  it('writes a service without an edge configuration', async () => {
    const reply: Reply = (body) =>
      body.query.startsWith('query')
        ? { status: 200, body: { data: { serviceInstance: { edgeConfig: null } } } }
        : { status: 200, body: { data: {} } }
    expect((await pushEdge({ settings: SETTINGS, credential: ACCOUNT, fetch: platform(reply) }, excluded(1), signal))[0]?.result).toBe(
      'written'
    )
  })

  it('reads rules of another shape as none', async () => {
    expect(
      (await pushEdge({ settings: SETTINGS, credential: ACCOUNT, fetch: platform(holding({ rules: 'x' })) }, excluded(1), signal))[0]
        ?.result
    ).toBe('written')
  })

  it('fails after trying every service when one fails', async () => {
    const settings = { ...SETTINGS, targets: [{ name: 'down', serviceId: 'down' }, ...SETTINGS.targets] }
    const reply: Reply = (body) => (body.variables['serviceId'] === 'down' ? { status: 500, body: {} } : holding(null)(body))
    await expect(pushEdge({ settings, credential: ACCOUNT, fetch: platform(reply) }, excluded(1), signal)).rejects.toThrow(
      'the edge rules of down could not be written'
    )
  })

  it('fails on an answer with errors', async () => {
    await expect(
      pushEdge(
        { settings: SETTINGS, credential: ACCOUNT, fetch: platform(() => ({ status: 200, body: { errors: [{}], data: null } })) },
        [],
        signal
      )
    ).rejects.toThrow('stats')
  })

  it('fails on an answer without data', async () => {
    await expect(
      pushEdge({ settings: SETTINGS, credential: ACCOUNT, fetch: platform(() => ({ status: 200, body: { data: null } })) }, [], signal)
    ).rejects.toThrow('stats')
  })

  it.each([
    ['an account token as a bearer', { kind: 'account', token: 'the-token' }, { Authorization: 'Bearer the-token' }],
    ['a project token as a project access token', { kind: 'project', token: 'the-token' }, { 'Project-Access-Token': 'the-token' }],
  ] as const)('sends %s', async (_title, credential, header) => {
    const headers: Readonly<Record<string, string>>[] = []
    const fetch = async (_url: string, call: EdgeCall): Promise<Response> => {
      headers.push(call.headers)
      return new Response(stringify({ data: { serviceInstance: { edgeConfig: { edgeRules: null } } } }))
    }
    await pushEdge({ settings: SETTINGS, credential, fetch }, [], signal)
    expect(headers).toEqual([{ ...header, 'Content-Type': 'application/json' }])
  })
})

describe('edgeCredential', () => {
  it.each([
    ['the project token while both are set', 'p', 'a', { kind: 'project', token: 'p' }],
    ['the project token alone', 'p', null, { kind: 'project', token: 'p' }],
    ['the account token alone', null, 'a', { kind: 'account', token: 'a' }],
    ['nothing without a token', null, null, null],
  ] as const)('chooses %s', (_title, project, account, chosen) => {
    expect(edgeCredential(project, account)).toEqual(chosen)
  })
})
