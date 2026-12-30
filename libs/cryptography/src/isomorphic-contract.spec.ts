import { createUint8Array } from '@hyperfrontend/immutable-api-utils/built-in-copy/typed-arrays'
import { describe, expect, it } from '@hyperfrontend/testing'
import * as browser from './browser'
import * as node from './node'

// note: the browser binding runs on Node's own Web Crypto here, so these cases pin the contract each binding's code keeps, not a browser's conformance to the Web Crypto standard.

/** What a call came to: its value, or the class, name and message of what it threw. */
type Outcome = { readonly value: unknown } | { readonly threw: string }

/**
 * Runs a call and describes its outcome, so two bindings' outcomes compare in one assertion.
 *
 * @param call - The function whose result or error is described
 * @returns The value, with byte arrays as their length, or what was thrown
 */
async function outcome(call: () => unknown): Promise<Outcome> {
  try {
    const value = await call()
    return { value: value instanceof Uint8Array ? `${value.length} bytes` : value }
  } catch (error) {
    const thrown = error as Error
    return { threw: `${thrown.constructor.name} ${thrown.name}: ${thrown.message}` }
  }
}

/**
 * Both bindings' outcomes for the same call.
 *
 * @param call - The function to run against each binding
 * @returns The browser's outcome and the Node.js one
 */
async function both(call: (binding: typeof browser) => unknown): Promise<[Outcome, Outcome]> {
  return [await outcome(() => call(browser)), await outcome(() => call(node))]
}

const bytes = (length: number, fill = 7): Uint8Array<ArrayBuffer> => createUint8Array(length).fill(fill)

describe('the browser and Node.js bindings', () => {
  it.each([16, 65_536, 65_537, 1 << 20])('draw %s random bytes alike', async (length) => {
    const [fromBrowser, fromNode] = await both((binding) => binding.getRandomValues(length))
    expect(fromBrowser).toEqual(fromNode)
  })

  it.each([0, null, Number.NaN, -1, 1.5, Number.POSITIVE_INFINITY, '4', 2 ** 31])('refuse a byte length of %s alike', async (length) => {
    const [fromBrowser, fromNode] = await both((binding) => binding.getRandomValues(length as number))
    expect([fromBrowser, 'threw' in fromBrowser]).toEqual([fromNode, true])
  })

  it.each(['SHA-256', 'SHA-384', 'SHA-512'] as const)('hash with %s alike', async (algorithm) => {
    const [fromBrowser, fromNode] = await both((binding) => binding.createHash('héllo \ud800 wörld', algorithm))
    expect(fromBrowser).toEqual(fromNode)
  })

  it.each([
    ['MD5', 'data'],
    ['SHA-1', 'data'],
    ['SHA-256', 42],
  ])('refuse to hash with %s over %s alike', async (algorithm, data) => {
    const [fromBrowser, fromNode] = await both((binding) => binding.createHash(data as string, algorithm as 'SHA-256'))
    expect([fromBrowser, fromNode]).toEqual([{ threw: 'Error Error: Error creating hash' }, { threw: 'Error Error: Error creating hash' }])
  })

  it('stretch a password to the same key material', async () => {
    const [fromBrowser, fromNode] = await both(async (binding) => [...(await binding.stretchPassword('password', bytes(16)))])
    expect(fromBrowser).toEqual(fromNode)
  })

  it('derive the same time-based password', async () => {
    const at = new Date(Date.UTC(2026, 11, 30, 12))
    const [fromBrowser, fromNode] = await both((binding) => binding.getTimeBasedPassword(at, 60_000, -1))
    expect(fromBrowser).toEqual(fromNode)
  })

  it('decrypt in Node.js what the browser encrypted', async () => {
    expect(await node.decrypt(await browser.encrypt('a message', 'password'), 'password')).toBe('a message')
  })

  it('decrypt in the browser what Node.js encrypted', async () => {
    expect(await browser.decrypt(await node.encrypt('a message', 'password'), 'password')).toBe('a message')
  })

  it('refuse an empty message alike', async () => {
    const [fromBrowser, fromNode] = await both((binding) => binding.encrypt('', 'password'))
    expect(fromBrowser).toEqual(fromNode)
  })

  it('refuse a wrong password alike', async () => {
    const sealed = await browser.encrypt('a message', 'password')
    const [fromBrowser, fromNode] = await both((binding) => binding.decrypt(sealed, 'wrong'))
    expect(fromBrowser).toEqual(fromNode)
  })

  it("open each other's sealed messages under keys expanded from the same material", async () => {
    const [keyInBrowser, keyInNode] = await Promise.all(
      [browser, node].map((binding) => binding.expandKey(bytes(32), bytes(16, 1), bytes(4, 2), ['encrypt', 'decrypt']))
    )
    const sealed = await browser.seal(keyInBrowser as CryptoKey, bytes(12, 3), bytes(0), bytes(5, 4))
    expect([...(await node.open(keyInNode as CryptoKey, bytes(12, 3), bytes(0), sealed))]).toEqual([4, 4, 4, 4, 4])
  })

  it('agree the same secret across bindings', async () => {
    const [inBrowser, inNode] = await Promise.all([browser.createKeyAgreement(), node.createKeyAgreement()])
    const [browserSecret, nodeSecret] = await Promise.all([
      inBrowser.deriveSecret(inNode.publicKey),
      inNode.deriveSecret(inBrowser.publicKey),
    ])
    expect([...browserSecret]).toEqual([...nodeSecret])
  })
})
