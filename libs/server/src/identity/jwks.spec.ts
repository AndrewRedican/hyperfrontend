import type { HandClock } from '../service/__test-utils__/hand-clock'
import type { HttpError } from '../service/http-error'
import type { TestKeyPair } from './__test-utils__/keys'
import type { ScriptedFetch, ScriptStep } from './__test-utils__/scripted-fetch'
import type { KeySet, KeySource } from './jwks'
import type { ReadJws } from './jws'
import type { HttpAnswer, RemoteDocumentOptions } from './types'
import { createDeferred, describe, expect, flushPromises, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { ecPair, rsaPair } from './__test-utils__/keys'
import { ENTRA_TENANT_KEY_SET } from './__test-utils__/recorded/entra'
import { GITHUB_ACTIONS_KEY_SET } from './__test-utils__/recorded/github-actions'
import { GITLAB_KEY_SET } from './__test-utils__/recorded/gitlab'
import { GOOGLE_KEY_SET } from './__test-utils__/recorded/google'
import { recordingContext } from './__test-utils__/requests'
import { jsonAnswer, scriptedFetch, textAnswer } from './__test-utils__/scripted-fetch'
import { keySet, signToken } from './__test-utils__/tokens'
import { acceptKeySet, chooseKey, keySource, signatureRefusal } from './jwks'
import { readJws } from './jws'
import { resolveDocumentOptions } from './remote-document'

/** A key source under test with everything a spec drives it by. */
interface Bench {
  /** The keys of one scripted provider. */
  readonly keys: KeySource
  /** The clock the cache counts on. */
  readonly clock: HandClock
  /** The scripted provider. */
  readonly provider: ScriptedFetch
}

const RECORDED: readonly (readonly [string, string])[] = [
  ['Google', GOOGLE_KEY_SET],
  ['Entra', ENTRA_TENANT_KEY_SET],
  ['GitLab', GITLAB_KEY_SET],
  ['GitHub Actions', GITHUB_ACTIONS_KEY_SET],
]

const ADDRESS = 'https://issuer.example/jwks'
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }
const A = ecPair('issuer-a')
const B = ecPair('issuer-b')

/**
 * Builds the keys of a scripted provider on a hand clock.
 *
 * @param steps - The provider's script.
 * @param options - Numbers that replace the defaults of the cache.
 * @returns The keys, the clock and the provider.
 */
const bench = (steps: readonly ScriptStep[], options?: RemoteDocumentOptions): Bench => {
  const clock = handClock()
  const provider = scriptedFetch(steps)
  return { keys: keySource({ url: ADDRESS, options: resolveDocumentOptions(options), http: provider.http, clock }), clock, provider }
}

/**
 * Answers a key set that publishes pairs under key ids.
 *
 * @param entries - The key ids and their pairs.
 * @returns The provider's answer.
 */
const publishes = (...entries: readonly (readonly [string, TestKeyPair])[]): HttpAnswer =>
  jsonAnswer(200, keySet(entries.map(([kid, pair]) => ({ kid, pair }))))

/**
 * Signs a token and reads it, as a verifier does before it asks for a key.
 *
 * @param header - The token's header.
 * @param pair - The pair that signs.
 * @returns The token as read.
 */
const signedBy = (header: Record<string, unknown>, pair: TestKeyPair): ReadJws =>
  readJws(signToken(header, { sub: 'u-1' }, pair.privateKey), 8192, ['jwt']) as ReadJws

/**
 * Settles a promise into what a spec asserts on.
 *
 * @param pending - A lookup or a signature check.
 * @returns What it resolved with, or the status and code it rejected with.
 */
const outcome = (pending: Promise<unknown>): Promise<unknown> =>
  pending.then(
    (value) => value,
    (error: HttpError) => ({ status: error.status, code: error.code })
  )

describe('acceptKeySet', () => {
  it('keeps the keys of a set with both types', async () => {
    const kept = (await acceptKeySet(
      keySet([
        { kid: 'a1', pair: A },
        { kid: 'r1', pair: rsaPair() },
      ])
    )) as KeySet
    expect(kept.map(({ kid, algorithm }) => [kid, algorithm])).toEqual([
      ['a1', 'ES256'],
      ['r1', 'RS256'],
    ])
  })

  it('skips an encryption key beside the signing keys', async () => {
    const kept = (await acceptKeySet(keySet([{ kid: 'r1', pair: rsaPair() }], { encryptionKey: true }))) as KeySet
    expect(kept.map(({ kid }) => kid)).toEqual(['r1'])
  })

  it('skips an entry that is no object beside one that is kept', async () => {
    const kept = (await acceptKeySet({ keys: [null, 'RSA', ...(keySet([{ kid: 'a1', pair: A }])['keys'] as unknown[])] })) as KeySet
    expect(kept.map(({ kid }) => kid)).toEqual(['a1'])
  })

  it('keeps keys beside members no reader knows, of the keys and of the set', async () => {
    expect(await acceptKeySet(keySet([{ kid: 'a1', pair: A }], { unknownMembers: true }))).toHaveLength(1)
  })

  it('keeps keys that carry no alg', async () => {
    expect(await acceptKeySet(keySet([{ kid: 'r1', pair: rsaPair() }], { withoutAlg: true }))).toHaveLength(1)
  })

  it('keeps keys that carry no kid, as keys without an id', async () => {
    const kept = (await acceptKeySet(keySet([{ kid: 'a1', pair: A }], { withoutKid: true }))) as KeySet
    expect(kept.map(({ kid }) => kid)).toEqual([undefined])
  })

  it('keeps a key whose modulus is written with a leading zero byte', async () => {
    expect(await acceptKeySet(keySet([{ kid: 'r1', pair: rsaPair() }], { leadingZero: true }))).toHaveLength(1)
  })

  it('refuses a set whose only key has an exponent of 1', async () => {
    expect(await acceptKeySet(keySet([{ kid: 'r1', pair: rsaPair() }], { exponentOne: true }))).toBeNull()
  })

  it('refuses a set with no entry at all', async () => {
    expect(await acceptKeySet({ keys: [] })).toBeNull()
  })

  it('refuses a body without keys', async () => {
    expect(await acceptKeySet({ jwks: [] })).toBeNull()
  })

  it('refuses keys that are no array', async () => {
    expect(await acceptKeySet({ keys: { a1: A.jwk } })).toBeNull()
  })

  it('keeps a set of 64 entries', async () => {
    expect(await acceptKeySet(keySet(Array.from({ length: 64 }, (_, index) => ({ kid: `a${index}`, pair: A }))))).toHaveLength(64)
  })

  it('refuses a set of 65 entries whole', async () => {
    expect(await acceptKeySet(keySet(Array.from({ length: 65 }, (_, index) => ({ kid: `a${index}`, pair: A }))))).toBeNull()
  })

  it('freezes the kept keys', async () => {
    expect(Object.isFrozen(await acceptKeySet(keySet([{ kid: 'a1', pair: A }])))).toBe(true)
  })

  for (const [provider, document] of RECORDED) {
    it(`accepts the recorded ${provider} key set as it was published, keeping every entry`, async () => {
      const body = JSON.parse(document) as { keys: unknown[] }
      expect(await acceptKeySet(body)).toHaveLength(body.keys.length)
    })
  }
})

describe('chooseKey', () => {
  /**
   * Reads a set made from pairs.
   *
   * @param entries - The key ids and their pairs.
   * @returns The kept keys.
   */
  const kept = async (...entries: readonly (readonly [string, TestKeyPair])[]): Promise<KeySet> =>
    (await acceptKeySet(keySet(entries.map(([kid, pair]) => ({ kid, pair }))))) as KeySet

  it('chooses by key id and type', async () => {
    const keys = await kept(['a1', A], ['a2', B], ['r1', rsaPair()])
    expect(chooseKey(keys, 'ES256', 'a2')).toBe(keys[1]?.key)
  })

  it('chooses the only key of the type for a token without a key id', async () => {
    const keys = await kept(['r1', rsaPair()], ['a1', A])
    expect(chooseKey(keys, 'ES256', undefined)).toBe(keys[1]?.key)
  })

  it('chooses no key for a token without a key id when two keys of the type are in the set', async () => {
    expect(chooseKey(await kept(['a1', A], ['a2', B]), 'ES256', undefined)).toBeNull()
  })

  it('chooses no key for a token without a key id when no key of the type is in the set', async () => {
    expect(chooseKey(await kept(['a1', A]), 'RS256', undefined)).toBeNull()
  })

  it('chooses no key when two keys of one key id and type are in the set', async () => {
    expect(chooseKey(await kept(['a1', A], ['a1', B]), 'ES256', 'a1')).toBeNull()
  })

  it('chooses no key for a key id that names a key of the other type', async () => {
    expect(chooseKey(await kept(['a1', A], ['r1', rsaPair()]), 'RS256', 'a1')).toBeNull()
  })

  it('chooses no key for a key id the set lacks', async () => {
    expect(chooseKey(await kept(['a1', A]), 'ES256', 'a2')).toBeNull()
  })

  it('chooses the key of the type when one key id is used once for each type', async () => {
    const keys = await kept(['k1', A], ['k1', rsaPair()])
    expect(chooseKey(keys, 'RS256', 'k1')).toBe(keys[1]?.key)
  })

  it('does not answer a token that names a key id with a key that has none', async () => {
    const keys = (await acceptKeySet(keySet([{ kid: 'a1', pair: A }], { withoutKid: true }))) as KeySet
    expect(chooseKey(keys, 'ES256', 'a1')).toBeNull()
  })
})

describe('signatureRefusal', () => {
  it('passes an ES256 token signed by the key its key id names', async () => {
    const { keys } = bench([publishes(['a1', A], ['a2', B])])
    expect(await signatureRefusal(keys, signedBy({ alg: 'ES256', kid: 'a2' }, B), recordingContext())).toBeNull()
  })

  it('passes an RS256 token signed by the key its key id names', async () => {
    const { keys } = bench([publishes(['a1', A], ['r1', rsaPair()])])
    expect(await signatureRefusal(keys, signedBy({ alg: 'RS256', kid: 'r1' }, rsaPair()), recordingContext())).toBeNull()
  })

  it('refuses a token signed by another key than the one its key id names', async () => {
    const { keys } = bench([publishes(['a1', A], ['a2', B])])
    expect(await signatureRefusal(keys, signedBy({ alg: 'ES256', kid: 'a1' }, B), recordingContext())).toBe('token-signature')
  })

  it('refuses a token whose payload was changed after it was signed', async () => {
    const { keys } = bench([publishes(['a1', A])])
    const signed = signedBy({ alg: 'ES256', kid: 'a1' }, A)
    const forged = {
      ...signed,
      signingInput: `${signed.signingInput.split('.')[0]}.${Buffer.from('{"sub":"admin"}').toString('base64url')}`,
    }
    expect(await signatureRefusal(keys, forged, recordingContext())).toBe('token-signature')
  })

  it('refuses an RS256 token whose key id names a P-256 key, whatever signed it', async () => {
    const { keys } = bench([publishes(['a1', A], ['r1', rsaPair()])])
    expect(await signatureRefusal(keys, signedBy({ alg: 'RS256', kid: 'a1' }, rsaPair()), recordingContext())).toBe('token-key-unknown')
  })

  it('refuses a token that names no key id when two keys fit', async () => {
    const { keys } = bench([publishes(['a1', A], ['a2', B])])
    expect(await signatureRefusal(keys, signedBy({ alg: 'ES256' }, A), recordingContext())).toBe('token-key-unknown')
  })

  it('refuses a token whose key id the provider lists twice', async () => {
    const { keys } = bench([publishes(['a1', A], ['a1', B])])
    expect(await signatureRefusal(keys, signedBy({ alg: 'ES256', kid: 'a1' }, A), recordingContext())).toBe('token-key-unknown')
  })

  it('rejects with 503 when the provider is down and no keys are held', async () => {
    const { keys } = bench([new Error('down')])
    expect(await outcome(signatureRefusal(keys, signedBy({ alg: 'ES256', kid: 'a1' }, A), recordingContext()))).toEqual(UNAVAILABLE)
  })
})

describe('keySource', () => {
  it('fetches nothing before the first lookup', () => {
    expect(bench([publishes(['a1', A])]).provider.calls).toEqual([])
  })

  it('fetches the key set once, with GET and the JSON accept header, and answers later lookups from memory', async () => {
    const { keys, provider } = bench([publishes(['a1', A])])
    await keys.find('ES256', 'a1', recordingContext())
    await keys.find('ES256', 'a1', recordingContext())
    expect(provider.calls.map(({ url, method, headers }) => ({ url, method, headers }))).toEqual([
      { url: ADDRESS, method: 'GET', headers: { Accept: 'application/json' } },
    ])
  })

  it('accepts a recorded key set through the cache and finds a key of it by its id', async () => {
    const { keys } = bench([textAnswer(200, GOOGLE_KEY_SET)])
    const kid = (JSON.parse(GOOGLE_KEY_SET) as { keys: { kid: string }[] }).keys[0]?.kid
    expect(await keys.find('RS256', kid, recordingContext())).not.toBeNull()
  })

  it('reports a set with no usable key as a failed fetch, once', async () => {
    const context = recordingContext()
    const { keys } = bench([jsonAnswer(200, keySet([{ kid: 'r1', pair: rsaPair() }], { exponentOne: true }))])
    await outcome(keys.find('RS256', 'r1', context))
    expect(context.reports.map(([code]) => code)).toEqual(['jwks-fetch-failed'])
  })

  it('answers 503 for a set with no usable key', async () => {
    const { keys } = bench([jsonAnswer(200, { keys: [] })])
    expect(await outcome(keys.find('ES256', 'a1', recordingContext()))).toEqual(UNAVAILABLE)
  })

  describe('a key id the set lacks', () => {
    it('fetches once more after the cooldown and finds a key the provider has added', async () => {
      const { keys, clock, provider } = bench([publishes(['a1', A]), publishes(['a1', A], ['a2', B])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(30000)
      const jws = signedBy({ alg: 'ES256', kid: 'a2' }, B)
      expect({ refusal: await signatureRefusal(keys, jws, recordingContext()), calls: provider.calls.length }).toEqual({
        refusal: null,
        calls: 2,
      })
    })

    it('does not fetch again within the cooldown', async () => {
      const { keys, clock, provider } = bench([publishes(['a1', A]), publishes(['a1', A], ['a2', B])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(29999)
      expect({ key: await keys.find('ES256', 'a2', recordingContext()), calls: provider.calls.length }).toEqual({ key: null, calls: 1 })
    })

    it('does not fetch twice for a first lookup that names an unknown key id', async () => {
      const { keys, provider } = bench([publishes(['a1', A]), publishes(['a1', A], ['a2', B])])
      expect({ key: await keys.find('ES256', 'a2', recordingContext()), calls: provider.calls.length }).toEqual({ key: null, calls: 1 })
    })

    it('makes one fetch for many lookups at once, never a storm', async () => {
      const { keys, clock, provider } = bench([publishes(['a1', A])], { cooldownMs: 30000 })
      provider.queue(publishes(['a1', A]), publishes(['a1', A]), publishes(['a1', A]))
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(30000)
      const found = await Promise.all(Array.from({ length: 25 }, (_, index) => keys.find('ES256', `unknown-${index}`, recordingContext())))
      expect({ found: found.filter((key) => key !== null), calls: provider.calls.length }).toEqual({ found: [], calls: 2 })
    })

    it('makes at most one fetch per cooldown however many unknown key ids arrive', async () => {
      const { keys, clock, provider } = bench([publishes(['a1', A])])
      provider.queue(...Array.from({ length: 10 }, () => publishes(['a1', A])))
      await keys.find('ES256', 'a1', recordingContext())
      for (let second = 1; second <= 90; second += 1) {
        clock.shift(1000)
        await keys.find('ES256', `unknown-${second}`, recordingContext())
      }
      expect(provider.calls).toHaveLength(4)
    })

    it('joins the fetch in flight instead of starting another', async () => {
      const held = createDeferred<HttpAnswer>()
      const { keys, clock, provider } = bench([publishes(['a1', A]), held.promise])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(30000)
      const lookups = [keys.find('ES256', 'a2', recordingContext()), keys.find('ES256', 'a2', recordingContext())]
      await flushPromises()
      held.resolve(publishes(['a2', B]))
      const found = await Promise.all(lookups)
      expect({ found: found.map((key) => key !== null), calls: provider.calls.length }).toEqual({ found: [true, true], calls: 2 })
    })

    it('never fetches again for a token that names no key id', async () => {
      const { keys, clock, provider } = bench([publishes(['a1', A], ['a2', B]), publishes(['a1', A])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(30000)
      expect({ key: await keys.find('ES256', undefined, recordingContext()), calls: provider.calls.length }).toEqual({
        key: null,
        calls: 1,
      })
    })

    it('answers no key, and no failure, when the fetch for an unknown key id fails', async () => {
      const { keys, clock } = bench([publishes(['a1', A]), new Error('down')])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(30000)
      expect(await outcome(keys.find('ES256', 'a2', recordingContext()))).toBeNull()
    })
  })

  describe('the age of the keys', () => {
    it('does not fetch again within the refresh time', async () => {
      const { keys, clock, provider } = bench([publishes(['a1', A]), publishes(['a2', B])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(599999)
      await keys.find('ES256', 'a1', recordingContext())
      expect(provider.calls).toHaveLength(1)
    })

    it('answers from the keys it holds without waiting once the refresh time has passed, and starts one fetch beside the request', async () => {
      const held = createDeferred<HttpAnswer>()
      const { keys, clock, provider } = bench([publishes(['a1', A]), held.promise])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(600000)
      const found = [await keys.find('ES256', 'a1', recordingContext()), await keys.find('ES256', 'a1', recordingContext())]
      held.resolve(publishes(['a1', A]))
      expect({ found: found.map((key) => key !== null), calls: provider.calls.length }).toEqual({ found: [true, true], calls: 2 })
    })

    it('stops trusting a key the provider removed once the refresh has landed', async () => {
      const { keys, clock } = bench([publishes(['a1', A]), publishes(['a2', B])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(600000)
      await keys.find('ES256', 'a1', recordingContext())
      await flushPromises()
      expect(await keys.find('ES256', 'a1', recordingContext())).toBeNull()
    })

    it('goes on with the keys it holds while the provider is down, one millisecond short of the stale limit', async () => {
      const { keys, clock } = bench([publishes(['a1', A])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(86399999)
      expect(await keys.find('ES256', 'a1', recordingContext())).not.toBeNull()
    })

    it('stops using keys at the stale limit when the provider is still down', async () => {
      const { keys, clock } = bench([publishes(['a1', A])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(86400000)
      expect(await outcome(keys.find('ES256', 'a1', recordingContext()))).toEqual(UNAVAILABLE)
    })

    it('holds keys for no longer than the stale limit it is given', async () => {
      const { keys, clock } = bench([publishes(['a1', A])], { maxStaleMs: 3600000 })
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(3600000)
      expect(await outcome(keys.find('ES256', 'a1', recordingContext()))).toEqual(UNAVAILABLE)
    })

    it('reports each failed refresh once, through the context of the request that started it', async () => {
      const { keys, clock } = bench([publishes(['a1', A])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(600000)
      const context = recordingContext()
      await keys.find('ES256', 'a1', context)
      await flushPromises()
      expect(context.reports.map(([code]) => code)).toEqual(['jwks-fetch-failed'])
    })

    it('counts a clock that was set back as past every bound, and fetches the keys again', async () => {
      const { keys, clock, provider } = bench([publishes(['a1', A]), publishes(['a2', B])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(-60000)
      expect({ key: (await keys.find('ES256', 'a2', recordingContext())) !== null, calls: provider.calls.length }).toEqual({
        key: true,
        calls: 2,
      })
    })

    it('does not trust keys from the future of a clock that was set back when the provider is down', async () => {
      const { keys, clock } = bench([publishes(['a1', A])])
      await keys.find('ES256', 'a1', recordingContext())
      clock.shift(-60000)
      expect(await outcome(keys.find('ES256', 'a1', recordingContext()))).toEqual(UNAVAILABLE)
    })
  })
})
