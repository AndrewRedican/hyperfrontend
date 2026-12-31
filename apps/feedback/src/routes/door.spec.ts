import type { ServiceRequest, StepContext } from '@hyperfrontend/server'
import { describe, expect, it } from '@hyperfrontend/testing'
import { operatorDoor } from './door'

/**
 * Asks the door about one request.
 *
 * @param address - The client's address.
 * @param headers - The request's headers.
 * @returns `passed` when the door let it through, else the status it refused with.
 */
async function ask(address: string, headers: Record<string, string> = {}): Promise<string | number> {
  const request = { headers } as unknown as ServiceRequest
  const context = { client: { address }, annotate: () => undefined } as unknown as StepContext
  try {
    await operatorDoor(request, context, async () => ({ status: 204, headers: {}, body: null }))
    return 'passed'
  } catch (error) {
    return (error as { status: number }).status
  }
}

describe('operatorDoor', () => {
  it.each(['127.0.0.1', '::1', '::ffff:127.0.0.1'])('lets through a caller on the machine itself at %s', async (address) => {
    expect(await ask(address)).toBe('passed')
  })

  it.each(['10.0.0.4', 'fd12::4', '::ffff:10.0.0.4', ''])('refuses a caller at %j', async (address) => {
    expect(await ask(address)).toBe(403)
  })

  it.each(['forwarded', 'x-forwarded-for', 'x-real-ip', 'x-gateway-key'])('refuses a loopback caller that carries %s', async (header) => {
    expect(await ask('127.0.0.1', { [header]: '127.0.0.1' })).toBe(403)
  })
})
