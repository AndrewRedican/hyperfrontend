import type { Step } from './contract'
import type { ServiceOptions } from './service'
import { describe, expect, it } from '@hyperfrontend/testing'
import { resolveServiceOptions } from './service-options'

const answer: Step = () => ({ status: 204, headers: {}, body: null })

/**
 * Resolves options that differ from a valid minimum in the fields given, typed loosely so a spec can pass what the compiler refuses.
 *
 * @param fields - The fields to set or replace.
 * @returns What the resolver returned.
 */
const resolve = (fields: Record<string, unknown> = {}): ReturnType<typeof resolveServiceOptions> =>
  resolveServiceOptions({ steps: [answer], port: 8080, ...fields } as ServiceOptions)

/**
 * Lists the problems the resolver names for the given fields.
 *
 * @param fields - The fields to set or replace.
 * @returns The lines of the thrown error's message, or an empty list when nothing was thrown.
 */
const problems = (fields: Record<string, unknown>): string[] => {
  try {
    resolve(fields)
  } catch (error) {
    return (error as Error).message.split(/\r?\n/)
  }
  return []
}

const HEAD = 'Invalid service options:'
const POSITIVE = [
  'headersTimeoutMs',
  'requestTimeoutMs',
  'readIdleTimeoutMs',
  'keepAliveTimeoutMs',
  'writeIdleTimeoutMs',
  'streamIdleTimeoutMs',
]

describe('resolveServiceOptions', () => {
  describe('defaults', () => {
    it('fills every bound a service did not set', () => {
      expect(resolve()).toEqual({
        steps: [answer],
        port: 8080,
        host: undefined,
        bodyBytes: 65536,
        headersTimeoutMs: 10000,
        requestTimeoutMs: 60000,
        readIdleTimeoutMs: 60000,
        keepAliveTimeoutMs: 5000,
        writeIdleTimeoutMs: 30000,
        streamIdleTimeoutMs: 60000,
        graceMs: 10000,
        lingerMs: 5000,
        trustedProxyHops: 0,
      })
    })

    it('keeps every bound a service set', () => {
      const given = {
        steps: [answer, answer],
        port: 0,
        host: '127.0.0.1',
        bodyBytes: 0,
        headersTimeoutMs: 1,
        requestTimeoutMs: 2147483647,
        readIdleTimeoutMs: 1,
        keepAliveTimeoutMs: 1,
        writeIdleTimeoutMs: 2147483647,
        streamIdleTimeoutMs: 2147483647,
        graceMs: 0,
        lingerMs: 60000,
        trustedProxyHops: 16,
      }
      expect(resolve(given)).toEqual(given)
    })

    it('returns a frozen object', () => {
      expect(Object.isFrozen(resolve())).toBe(true)
    })

    it('copies the steps, so a list changed afterwards does not change the service', () => {
      const steps = [answer]
      const resolved = resolve({ steps })
      steps.push(answer)
      expect(resolved.steps).toEqual([answer])
    })

    it('freezes the steps it keeps', () => {
      expect(Object.isFrozen(resolve().steps)).toBe(true)
    })

    it('accepts an empty pipeline', () => {
      expect(resolve({ steps: [] }).steps).toEqual([])
    })

    it('accepts the largest port', () => {
      expect(resolve({ port: 65535 }).port).toBe(65535)
    })

    it('accepts a grace of the largest timer', () => {
      expect(resolve({ graceMs: 2147483647 }).graceMs).toBe(2147483647)
    })
  })

  describe('validation', () => {
    it('throws a TypeError', () => {
      expect(() => resolve({ port: -1 })).toThrow(TypeError)
    })

    it('refuses a member that is no option by its name', () => {
      expect(problems({ graceMS: 1000 })).toEqual([HEAD, '  - "graceMS" is not an option.'])
    })

    it('lists a member that is no option after the problems of the options', () => {
      expect(problems({ port: -1, trustProxyHops: 1 })).toEqual([
        HEAD,
        '  - "port" must be an integer between 0 and 65535.',
        '  - "trustProxyHops" is not an option.',
      ])
    })

    it.each([[undefined], [null], ['options'], [[]]])('refuses options given as %p', (options) => {
      expect(() => resolveServiceOptions(options as unknown as ServiceOptions)).toThrow(`${HEAD}\n  - "options" must be an object.`)
    })

    it.each([[undefined], ['not a list'], [[answer, 'not a step']], [{ length: 0 }]])('refuses steps given as %p', (steps) => {
      expect(problems({ steps })).toEqual([HEAD, '  - "steps" must be an array of functions.'])
    })

    it.each([[undefined], [-1], [65536], [80.5], ['8080'], [Number.NaN]])('refuses a port given as %p', (port) => {
      expect(problems({ port })).toEqual([HEAD, '  - "port" must be an integer between 0 and 65535.'])
    })

    it.each([[''], [0], [null]])('refuses a host given as %p', (host) => {
      expect(problems({ host })).toEqual([HEAD, '  - "host" must be a non-empty string.'])
    })

    it.each([[-1], [1.5], ['64'], [null], [Number.POSITIVE_INFINITY], [2 ** 53]])('refuses a body cap given as %p', (bodyBytes) => {
      expect(problems({ bodyBytes })).toEqual([HEAD, '  - "bodyBytes" must be a non-negative integer.'])
    })

    it.each(POSITIVE)('refuses a %s of zero', (name) => {
      expect(problems({ [name]: 0 })).toContain(`  - "${name}" must be a positive integer.`)
    })

    it.each(POSITIVE)('refuses a %s past the largest timer', (name) => {
      expect(problems({ [name]: 2147483648 })).toContain(`  - "${name}" must be a positive integer.`)
    })

    it.each(POSITIVE)('refuses a %s that is not a whole number', (name) => {
      expect(problems({ [name]: 1.5 })).toContain(`  - "${name}" must be a positive integer.`)
    })

    it.each(POSITIVE)('refuses a %s that is not a number', (name) => {
      expect(problems({ [name]: '1000' })).toContain(`  - "${name}" must be a positive integer.`)
    })

    it('accepts a header time equal to the request time, since Node.js is handed no request timeout of its own', () => {
      expect(problems({ headersTimeoutMs: 500, requestTimeoutMs: 500 })).toEqual([])
    })

    it('accepts a header time above the request time', () => {
      expect(problems({ headersTimeoutMs: 501, requestTimeoutMs: 500 })).toEqual([])
    })

    it('accepts a header time above the default request time', () => {
      expect(problems({ headersTimeoutMs: 60000 })).toEqual([])
    })

    it('accepts a request time below the default header time', () => {
      expect(problems({ requestTimeoutMs: 10000 })).toEqual([])
    })

    it.each([[-1], [2147483648], [0.5], ['0']])('refuses a grace given as %p', (graceMs) => {
      expect(problems({ graceMs })).toEqual([HEAD, '  - "graceMs" must be a non-negative integer.'])
    })

    it.each([[-1], [17], [1.5], [true], ['1']])('refuses trusted hops given as %p', (trustedProxyHops) => {
      expect(problems({ trustedProxyHops })).toEqual([HEAD, '  - "trustedProxyHops" must be an integer between 0 and 16, or a function.'])
    })

    it('accepts a function as trusted hops', () => {
      const hops = (): number => 1
      expect(resolve({ trustedProxyHops: hops }).trustedProxyHops).toBe(hops)
    })

    it.each([[60001], [1.5], [-1]])('refuses a linger given as %p', (lingerMs) => {
      expect(problems({ lingerMs })).toEqual([HEAD, '  - "lingerMs" must be an integer between 0 and 60000.'])
    })

    it('accepts a linger of 0', () => {
      expect(resolve({ lingerMs: 0 }).lingerMs).toBe(0)
    })

    it('names every problem in one error, in a fixed order', () => {
      expect(
        problems({
          trustedProxyHops: 17,
          lingerMs: -1,
          graceMs: -1,
          streamIdleTimeoutMs: 0,
          writeIdleTimeoutMs: 0,
          keepAliveTimeoutMs: 0,
          readIdleTimeoutMs: 0,
          requestTimeoutMs: 0,
          headersTimeoutMs: 0,
          bodyBytes: -1,
          host: '',
          port: 70000,
          steps: null,
        })
      ).toEqual([
        HEAD,
        '  - "steps" must be an array of functions.',
        '  - "port" must be an integer between 0 and 65535.',
        '  - "host" must be a non-empty string.',
        '  - "bodyBytes" must be a non-negative integer.',
        '  - "headersTimeoutMs" must be a positive integer.',
        '  - "requestTimeoutMs" must be a positive integer.',
        '  - "readIdleTimeoutMs" must be a positive integer.',
        '  - "keepAliveTimeoutMs" must be a positive integer.',
        '  - "writeIdleTimeoutMs" must be a positive integer.',
        '  - "streamIdleTimeoutMs" must be a positive integer.',
        '  - "graceMs" must be a non-negative integer.',
        '  - "lingerMs" must be an integer between 0 and 60000.',
        '  - "trustedProxyHops" must be an integer between 0 and 16, or a function.',
      ])
    })

    it('never puts an offending value in the message', () => {
      expect(problems({ host: 0, port: 'marker-port', steps: 'marker-steps', bodyBytes: 'marker-bytes' }).join('\n')).not.toContain(
        'marker'
      )
    })
  })
})
