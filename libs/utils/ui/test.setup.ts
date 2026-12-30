import { jest } from '@hyperfrontend/testing'

jest.useFakeTimers()

/**
 * Mock timer built-in copies to use actual global timer methods.
 *
 * The pause module captures timer references at module load time from
 * immutable-api-utils. This mock ensures jest.spyOn(global, 'setTimeout') captures
 * calls made through those references.
 */
jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  setTimeout: (handler: TimerHandler, timeout?: number, ...args: unknown[]) => globalThis.setTimeout(handler, timeout, ...args),
  clearTimeout: (id?: number) => globalThis.clearTimeout(id),
  setInterval: (handler: TimerHandler, timeout?: number, ...args: unknown[]) => globalThis.setInterval(handler, timeout, ...args),
  clearInterval: (id?: number) => globalThis.clearInterval(id),
}))
