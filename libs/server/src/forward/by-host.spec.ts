import type { BaseContext, ServiceRequest, ServiceResponse, Step } from '../service/contract'
import type { HostTable } from './by-host'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { byHost } from './by-host'

const ANSWER: ServiceResponse = { status: 200, headers: {}, body: null }
const PASSED: ServiceResponse = { status: 404, headers: {}, body: null }

/** What one run of a host table recorded. */
interface Run {
  /** What the step resolved with. */
  readonly response: ServiceResponse
  /** Which table step ran, if any. */
  readonly chosen: string | null
  /** How many times `next` was called. */
  readonly nexts: number
  /** What was annotated, as name and value pairs. */
  readonly annotations: unknown[][]
}

/**
 * Builds a table step that records its name and answers.
 *
 * @param name - The name it records.
 * @param ran - Where it records.
 * @returns The step.
 */
const answering =
  (name: string, ran: string[]): Step =>
  () => {
    ran.push(name)
    return ANSWER
  }

/**
 * Runs a request with a given Host header through a table of two hosts.
 *
 * @param host - The Host header, or `undefined` for none.
 * @param table - A table in place of the two-host one.
 * @returns What the run recorded.
 */
const run = async (host: string | undefined, table?: HostTable): Promise<Run> => {
  const ran: string[] = []
  const annotations: unknown[][] = []
  let nexts = 0
  const step = byHost(table ?? { 'api.example': answering('api', ran), 'stats.example': answering('stats', ran) })
  const request = { headers: host === undefined ? {} : { host } } as unknown as ServiceRequest
  const context = { annotate: (name: string, value: unknown) => void annotations.push([name, value]) } as unknown as BaseContext
  const response = await step(request, context, () => {
    nexts += 1
    return Promise.resolve(PASSED)
  })
  return { response, chosen: ran[0] ?? null, nexts, annotations }
}

/**
 * Reads the message `byHost` throws for a table.
 *
 * @param table - The table as given.
 * @returns The message.
 */
const refusal = (table: unknown): string => {
  try {
    byHost(table as HostTable)
    return ''
  } catch (error) {
    return (error as Error).message
  }
}

describe('byHost', () => {
  it('runs the step of a Host equal to a key', async () => {
    expect((await run('api.example')).chosen).toBe('api')
  })

  it('matches a Host in another letter case', async () => {
    expect((await run('API.Example')).chosen).toBe('api')
  })

  it('ignores a port', async () => {
    expect((await run('api.example:8443')).chosen).toBe('api')
  })

  it.each([
    ['a trailing dot', 'api.example.'],
    ['a bracketed literal with a port', '[::1]:8080'],
    ['a bracketed literal', '[::1]'],
    ['an empty port', 'api.example:'],
    ['a port that is no number', 'api.example:x'],
    ['two colons outside brackets', 'api.example:80:80'],
    ['an empty Host', ''],
    ['no Host', undefined],
    ['a host spelled like an object member', 'constructor'],
  ])('calls next for %s', async (_label, host) => {
    expect((await run(host)).nexts).toBe(1)
  })

  it('calls next once for an unknown host and answers with what it resolved', async () => {
    const result = await run('other.example')
    expect({ nexts: result.nexts, response: result.response }).toEqual({ nexts: 1, response: PASSED })
  })

  it('hands the chosen step the outer next', async () => {
    const delegating: Step = (_request, _context, next) => next()
    expect((await run('api.example', { 'api.example': delegating })).response).toEqual(PASSED)
  })

  it('annotates the host with the table key', async () => {
    expect((await run('API.Example:8443')).annotations).toEqual([['host', 'api.example']])
  })

  it('annotates nothing for an unknown host', async () => {
    expect((await run('other.example')).annotations).toEqual([])
  })

  it.each([
    ['no object', 'api.example', '"table" must be an object.'],
    ['an array', [], '"table" must be an object.'],
    ['no key', {}, '"table" must hold 1 to 64 hosts.'],
    [
      '65 keys',
      Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`h${index}.example`, jest.fn()])),
      '"table" must hold 1 to 64 hosts.',
    ],
    [
      'a key in upper case',
      { 'a.example': jest.fn(), 'API.example': jest.fn() },
      'table key 2 must be a lower-case host name without a port.',
    ],
    ['a key with a port', { 'api.example:80': jest.fn() }, 'table key 1 must be a lower-case host name without a port.'],
    ['a key with a trailing dot', { 'api.example.': jest.fn() }, 'table key 1 must be a lower-case host name without a port.'],
    ['an IPv4 literal', { '10.0.0.1': jest.fn() }, 'table key 1 must be a lower-case host name without a port.'],
    ['a bracketed literal', { '[::1]': jest.fn() }, 'table key 1 must be a lower-case host name without a port.'],
    ['a key with a space', { 'api example': jest.fn() }, 'table key 1 must be a lower-case host name without a port.'],
    ['a key with a line feed', { 'api.example\n': jest.fn() }, 'table key 1 must be a lower-case host name without a port.'],
    ['a value that is no function', { 'api.example': 'step' }, 'the step of table key 1 must be a function.'],
  ] as [string, unknown, string][])('refuses %s, naming the key by position', (_label, table, line) => {
    expect(refusal(table)).toBe(`Invalid byHost options:\n  - ${line}`)
  })

  it('never echoes a key', () => {
    expect(refusal({ 'SENTINEL.example': jest.fn() })).not.toContain('SENTINEL')
  })
})
