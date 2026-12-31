import { describe, expect, it } from '@hyperfrontend/testing'
import * as browser from './browser'
import * as node from './node'

/** What a call came to: its value, or the name and message of what it threw. */
type Outcome = { readonly value: unknown } | { readonly threw: string }

/**
 * Runs a call and describes its outcome, so two bindings' outcomes compare in one assertion.
 *
 * @param call - The function whose result or error is described
 * @returns The value, with byte arrays as plain arrays, or what was thrown
 */
function outcome(call: () => unknown): Outcome {
  try {
    const value = call()
    return { value: value instanceof Uint8Array ? [...value] : value }
  } catch (error) {
    const thrown = error as Error
    return { threw: `${thrown.name}: ${thrown.message}` }
  }
}

/**
 * Both bindings' outcomes for the same call.
 *
 * @param call - The function to run against each binding
 * @returns The browser's outcome and the Node.js one
 */
function both(call: (binding: typeof browser) => unknown): [Outcome, Outcome] {
  return [outcome(() => call(browser)), outcome(() => call(node))]
}

/** Base64 both bindings decode: standard and URL-safe, padded, partly padded and unpadded. */
const ACCEPTED = ['SGVsbG8=', 'SGVsbG8', 'SGVsbA=', '_-_-', '/w==', 'gA', '8J+RiPCfjIE', '8J-RiPCfjIE', '']

/** Text that is not base64, which both bindings refuse. */
const REFUSED = [
  'SGV sbG8=',
  'SGVs bG8',
  'SGVsbG8=\n',
  'SG Vs\tbG8',
  'S',
  'SGVs!bG8=',
  '====',
  'SGVsbG8==',
  'SGVsbG8===',
  'SGVsbG8=SGVs',
  'SGVsbA==x',
]

describe('the browser and Node.js bindings', () => {
  it.each(ACCEPTED)('decode %j to the same bytes', (text) => {
    const [fromBrowser, fromNode] = both((binding) => binding.base64ToUint8Array(text))
    expect([fromBrowser, 'value' in fromBrowser]).toEqual([fromNode, true])
  })

  it.each(ACCEPTED)('decode %j to the same text', (text) => {
    const [fromBrowser, fromNode] = both((binding) => binding.fromBase64(text))
    expect([fromBrowser, 'value' in fromBrowser]).toEqual([fromNode, true])
  })

  it.each(REFUSED)('refuse to decode %j to bytes alike', (text) => {
    const [fromBrowser, fromNode] = both((binding) => binding.base64ToUint8Array(text))
    expect([fromBrowser, fromNode]).toEqual([
      { threw: 'SyntaxError: The string to be decoded is not valid base64.' },
      { threw: 'SyntaxError: The string to be decoded is not valid base64.' },
    ])
  })

  it.each(REFUSED)('refuse to decode %j to text alike', (text) => {
    const [fromBrowser, fromNode] = both((binding) => binding.fromBase64(text))
    expect([fromBrowser, fromNode]).toEqual([
      { threw: 'SyntaxError: The string to be decoded is not valid base64.' },
      { threw: 'SyntaxError: The string to be decoded is not valid base64.' },
    ])
  })

  it.each(['hello', '\ud800', 'a\udfffb', '\u{1F600}', '', 'é'])('encode %j alike in every flavour', (text) => {
    const [fromBrowser, fromNode] = both((binding) => [
      binding.toBase64(text),
      binding.toBase64(text, true),
      binding.toBase64(text, true, true),
      binding.utf8StringToUint8Array(text),
    ])
    expect(fromBrowser).toEqual(fromNode)
  })

  it.each([[[0xff]], [[0xc0, 0x80]], [[0xed, 0xa0, 0x80]], [[0xf0, 0x9f, 0x98]], [[0xe2, 0x82]]])(
    'decode the malformed UTF-8 %j to the same text',
    (sequence) => {
      const encoded = node.uint8ArrayToBase64(new Uint8Array(sequence))
      const [fromBrowser, fromNode] = both((binding) => binding.fromBase64(encoded))
      expect(fromBrowser).toEqual(fromNode)
    }
  )

  it("decode each other's encoding", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255])
    expect([
      [...node.base64ToUint8Array(browser.uint8ArrayToBase64(bytes, true))],
      [...browser.base64ToUint8Array(node.uint8ArrayToBase64(bytes, true))],
    ]).toEqual([[...bytes], [...bytes]])
  })
})
