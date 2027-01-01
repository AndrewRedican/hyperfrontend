import type { TreeEnding } from './credential'
import { afterEach } from 'node:test'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it, jest } from '@hyperfrontend/testing'
import { useRepository } from './__test-utils__/repository'
import { credentialOf, CREDENTIAL_PATIENCE_MS, endTree, systemEnding } from './credential'

// why: the module keeps the timers it found at load, which fake timers enabled later never reach; asked through the global at each call, its patience runs on the fake clock while one is on and on the real one otherwise
jest.mock('@hyperfrontend/immutable-api-utils/built-in-copy/timers', () => ({
  setTimeout: (callback: () => void, delay?: number) => setTimeout(callback, delay),
  clearTimeout: (handle: NodeJS.Timeout) => clearTimeout(handle),
}))

/**
 * An ending of the platform named that keeps every signal and program it is asked for and sends or starts none.
 *
 * @param platform - The platform the ending is for
 * @param kill - What a signal does; nothing when left out
 * @returns The ending, and every signal and program it was asked for
 */
function endingFor(
  platform: NodeJS.Platform,
  kill: TreeEnding['kill'] = () => undefined
): { readonly ending: TreeEnding; readonly asked: unknown[][] } {
  const asked: unknown[][] = []
  return {
    asked,
    ending: {
      platform,
      kill: (target, signal) => {
        asked.push(['kill', target, signal])
        kill(target, signal)
      },
      start: (file, args) => void asked.push(['start', file, args]),
      systemRoot: 'C:\\Windows',
    },
  }
}

describe('credentialOf', () => {
  const repository = useRepository()

  afterEach(() => void jest.useRealTimers())

  it('answers the token the repository credential helper holds', async () => {
    expect(await credentialOf(repository().root, 'https://code.test')).toBe('helper-token')
  })

  it('asks for the protocol and the host of the web origin, its port included', async () => {
    repository().git([
      'config',
      'credential.helper',
      '!f() { while read l; do case "$l" in protocol=*) p=${l#protocol=};; host=*) h=${l#host=};; esac; done; printf "username=u\\npassword=%s-%s\\n" "$p" "$h"; }; f',
    ])
    expect(await credentialOf(repository().root, 'http://127.0.0.1:8080')).toBe('http-127.0.0.1:8080')
  })

  it('answers null where the helper holds nothing', async () => {
    repository().helper('nothing')
    expect(await credentialOf(repository().root, 'https://code.test')).toBeNull()
  })

  it('answers null where the helper fails', async () => {
    repository().helper('fails')
    expect(await credentialOf(repository().root, 'https://code.test')).toBeNull()
  })

  it('answers null where the helper answers an empty token', async () => {
    repository().git(['config', 'credential.helper', '!f() { printf "username=u\\npassword=\\n"; }; f'])
    expect(await credentialOf(repository().root, 'https://code.test')).toBeNull()
  })

  // why: the patience runs on the fake clock, so it runs out only once the helper is connected; on the real clock a slow runner let it run out while Git was still starting the helper, which was ended before it connected and left the test waiting for it until the file's limit. The test ends only once the helper is ended: a helper the spec let go of while the Windows tree kill was still on its way exited on its own and was killed writing its coverage file, and Node drops the whole coverage report for one empty file.
  it('ends the helper Git started, and answers null, once it takes longer than it is given', async () => {
    const hung = await repository().hang()
    jest.useFakeTimers({ doNotFake: ['setInterval', 'setImmediate', 'Date'] })
    const token = credentialOf(repository().root, 'https://code.test', { patienceMs: 100 })
    await hung.started
    jest.advanceTimersByTime(100)
    expect({ token: await token, helper: await hung.ended.then(() => 'ended') }).toEqual({ token: null, helper: 'ended' })
  })

  it('ends the helper Git started, and answers null, once it is given up on', async () => {
    const hung = await repository().hang()
    const giveUp = new AbortController()
    const token = credentialOf(repository().root, 'https://code.test', { signal: giveUp.signal })
    await hung.started
    giveUp.abort()
    expect({ token: await token, helper: await hung.ended.then(() => 'ended') }).toEqual({ token: null, helper: 'ended' })
  })

  it('answers null without asking where it was given up on before', async () => {
    expect(await credentialOf(repository().root, 'https://code.test', { signal: AbortSignal.abort() })).toBeNull()
  })

  it('answers null where it is given up on before Git could be started', async () => {
    jest.stubEnv('PATH', '')
    const giveUp = new AbortController()
    const token = credentialOf(repository().root, 'https://code.test', { signal: giveUp.signal })
    giveUp.abort()
    expect(await token).toBeNull()
  })

  it('answers null where Git cannot be started', async () => {
    jest.stubEnv('PATH', '')
    expect(await credentialOf(repository().root, 'https://code.test')).toBeNull()
  })

  it('gives the helper ten seconds', () => {
    expect(CREDENTIAL_PATIENCE_MS).toBe(10_000)
  })
})

describe('endTree', () => {
  it.each([['linux'], ['darwin']] as const)('sends SIGTERM to the group the process leads on %s', (platform) => {
    const { ending, asked } = endingFor(platform)
    endTree(4242, ending)
    expect(asked).toEqual([['kill', -4242, 'SIGTERM']])
  })

  it("kills the process's tree with the system's own taskkill on Windows", () => {
    const { ending, asked } = endingFor('win32')
    endTree(4242, ending)
    expect(asked).toEqual([['start', 'C:\\Windows\\System32\\taskkill.exe', ['/PID', '4242', '/T', '/F']]])
  })

  it('takes a group that has gone already as ended', () => {
    const { ending } = endingFor('linux', () => {
      throw createError('kill ESRCH')
    })
    expect(() => endTree(4242, ending)).not.toThrow()
  })
})

describe('systemEnding', () => {
  it('names the platform this process runs on', () => {
    expect(systemEnding().platform).toBe(process.platform)
  })

  it('starts a program that is not there without throwing', () => {
    expect(() => systemEnding().start('hf-no-such-program', [])).not.toThrow()
  })
})
