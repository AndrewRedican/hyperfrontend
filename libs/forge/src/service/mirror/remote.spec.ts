import type { ForgeSettings } from '../settings'
import type { MirrorRuntime } from './remote'
import { describe, expect, it } from '@hyperfrontend/testing'
import { SETTINGS } from '../__test-utils__/service'
import { failureCode, failureText, MIRROR_ERROR_CHARACTERS, mirrorLeaseMs, mirrorRemote, mirrorTurnMs, mirrorUrlProblem } from './remote'

const ORIGIN = 'https://git.acme.example'
const URL = `${ORIGIN}/acme/widgets.git`
const SECRET = 'a-mirror-secret-of-16+'
const BASIC = Buffer.from(`mirror-user:${SECRET}`).toString('base64')
const BOUNDS = [
  ['http.followRedirects', 'false'],
  ['http.lowSpeedLimit', '1'],
  ['http.lowSpeedTime', '600'],
]

/**
 * Builds what a mirror's remote is read from: one outbound origin, one credential for it, and its secret held.
 *
 * @param settings - Settings laid over those.
 * @param held - The held secrets by variable; the credential's own when omitted.
 * @param timeoutMs - The bound of a background call; 600,000 when omitted.
 * @returns The settings and the values.
 */
function runtimeOf(
  settings: Partial<ForgeSettings> = {},
  held: Readonly<Record<string, string | null>> = { FORGE_CREDENTIAL_REMOTE: SECRET },
  timeoutMs = 600000
): MirrorRuntime {
  return {
    settings: {
      ...SETTINGS,
      outbound: [ORIGIN],
      credentials: [{ name: 'remote', variable: 'FORGE_CREDENTIAL_REMOTE', origin: ORIGIN, username: 'mirror-user' }],
      ...settings,
    },
    values: {
      held: Object.fromEntries(
        Object.entries(held).map(([variable, value]) => [variable, value === null ? null : { reveal: () => value }])
      ),
      time: { FORGE_BACKGROUND_TIMEOUT: timeoutMs },
    },
  } as unknown as MirrorRuntime
}

describe('the limit of a turn that mirrors', () => {
  it('is three background calls at the default bound of ten minutes', () => {
    expect(mirrorTurnMs(600000)).toBe(1800000)
  })

  it('is three background calls at a bound of twenty minutes', () => {
    expect(mirrorTurnMs(1200000)).toBe(3600000)
  })

  it('is fifteen minutes at the least bound of one minute', () => {
    expect(mirrorTurnMs(60000)).toBe(900000)
  })

  it('is fifteen minutes where three background calls come to exactly that', () => {
    expect(mirrorTurnMs(300000)).toBe(900000)
  })
})

describe("the lease of a push mirror's job", () => {
  it('is a minute longer than its turn at the default bound', () => {
    expect(mirrorLeaseMs(600000)).toBe(1860000)
  })

  it('is a minute longer than its turn at a bound of twenty minutes', () => {
    expect(mirrorLeaseMs(1200000)).toBe(3660000)
  })

  it('is a minute longer than the least turn at the least bound', () => {
    expect(mirrorLeaseMs(60000)).toBe(960000)
  })
})

describe("the rule on a mirror's URL", () => {
  it('takes a URL of an origin the settings list', () => {
    expect(mirrorUrlProblem(URL, [ORIGIN])).toBe(null)
  })

  it('takes plain http to a loopback host the settings list', () => {
    expect(mirrorUrlProblem('http://127.0.0.1:8081/widgets.git', ['http://127.0.0.1:8081'])).toBe(null)
  })

  it('refuses an origin the settings do not list', () => {
    expect(mirrorUrlProblem('https://elsewhere.example/acme/widgets.git', [ORIGIN])).toBe('url-not-allowed')
  })

  it('refuses a loopback host the settings do not list', () => {
    expect(mirrorUrlProblem('http://127.0.0.1:8081/widgets.git', [ORIGIN])).toBe('url-not-allowed')
  })

  it('refuses a URL that names a user', () => {
    expect(mirrorUrlProblem('https://user:password@git.acme.example/acme/widgets.git', [ORIGIN])).toBe('invalid')
  })

  it('refuses a value that is not a string', () => {
    expect(mirrorUrlProblem({ href: URL }, [ORIGIN])).toBe('invalid')
  })

  it('refuses a URL of more than 2,048 characters', () => {
    expect(mirrorUrlProblem(`${ORIGIN}/${'a'.repeat(2048)}`, [ORIGIN])).toBe('invalid')
  })

  it('refuses a URL without its two slashes, which a parser reads as the listed origin and Git as an SSH address', () => {
    expect(mirrorUrlProblem('https:git.acme.example/acme/widgets.git', [ORIGIN])).toBe('invalid')
  })

  it('refuses a URL a parser would write another way, such as a host in capitals', () => {
    expect(mirrorUrlProblem('https://GIT.acme.example/acme/widgets.git', [ORIGIN])).toBe('invalid')
  })

  it('refuses a URL with a character a parser would encode', () => {
    expect(mirrorUrlProblem(`${ORIGIN}/acme/wid gets.git`, [ORIGIN])).toBe('invalid')
  })

  it('refuses what Git would read as an option', () => {
    expect(mirrorUrlProblem('--upload-pack=touch /tmp/owned', [ORIGIN])).toBe('invalid')
  })

  it('refuses a transport that runs a command', () => {
    expect(mirrorUrlProblem('ext::sh -c id', [ORIGIN])).toBe('url-not-allowed')
  })

  it('refuses a path on the machine', () => {
    expect(mirrorUrlProblem('file:///srv/git/widgets.git', [ORIGIN])).toBe('url-not-allowed')
  })

  it('refuses an SSH address', () => {
    expect(mirrorUrlProblem('git@git.acme.example:acme/widgets.git', [ORIGIN])).toBe('invalid')
  })
})

describe("a mirror's remote", () => {
  it('follows no redirect and gives up a stalled transfer, without a credential', () => {
    expect(mirrorRemote(runtimeOf(), { url: URL, credential: null })).toEqual({ url: URL, pairs: BOUNDS, secrets: [] })
  })

  it("sends its credential as Basic to the credential's origin alone, the user name before the secret", () => {
    expect(mirrorRemote(runtimeOf(), { url: URL, credential: 'remote' })).toEqual({
      url: URL,
      pairs: [[`http.${ORIGIN}/.extraHeader`, `Authorization: Basic ${BASIC}`], ...BOUNDS],
      secrets: [SECRET, BASIC],
    })
  })

  it('gives up a stalled transfer after the bound of a background call, in whole seconds rounded up', () => {
    const remote = mirrorRemote(runtimeOf({}, {}, 60500), { url: URL, credential: null })
    expect(typeof remote === 'string' ? remote : remote.pairs[2]).toEqual(['http.lowSpeedTime', '61'])
  })

  it('is frozen', () => {
    expect(Object.isFrozen(mirrorRemote(runtimeOf(), { url: URL, credential: 'remote' }))).toBe(true)
  })

  it('is refused for a URL the settings no longer list', () => {
    expect(mirrorRemote(runtimeOf({ outbound: [] }), { url: URL, credential: null })).toBe('url-not-allowed')
  })

  it('is refused for a URL that is none', () => {
    expect(mirrorRemote(runtimeOf(), { url: 'widgets', credential: null })).toBe('invalid')
  })

  it('is refused for a credential the settings no longer name', () => {
    expect(mirrorRemote(runtimeOf({ credentials: [] }), { url: URL, credential: 'remote' })).toBe('credential-missing')
  })

  it('is refused for a credential whose secret the environment does not hold', () => {
    expect(mirrorRemote(runtimeOf({}, { FORGE_CREDENTIAL_REMOTE: null }), { url: URL, credential: 'remote' })).toBe('credential-missing')
  })

  it('is refused for a credential whose variable the environment never declared', () => {
    expect(mirrorRemote(runtimeOf({}, {}), { url: URL, credential: 'remote' })).toBe('credential-missing')
  })

  it('is refused for a credential of another origin than its URL', () => {
    const elsewhere = { name: 'remote', variable: 'FORGE_CREDENTIAL_REMOTE', origin: 'https://elsewhere.example', username: 'mirror-user' }
    const runtime = runtimeOf({ outbound: [ORIGIN, elsewhere.origin], credentials: [elsewhere] })
    expect(mirrorRemote(runtime, { url: URL, credential: 'remote' })).toBe('credential-origin')
  })
})

describe('the text of a failed Git call', () => {
  it("is the exit code and what Git's standard error said", () => {
    expect(failureText({ code: 128, stderr: "fatal: repository 'https://git.acme.example/none/' not found\n" }, [])).toBe(
      "exit 128: fatal: repository 'https://git.acme.example/none/' not found"
    )
  })

  it('is the exit code alone for a call that said nothing', () => {
    expect(failureText({ code: 1, stderr: '' }, [])).toBe('exit 1')
  })

  it('says a signal ended a call that has no exit code', () => {
    expect(failureText({ code: null, stderr: '' }, [])).toBe('ended by a signal')
  })

  it('replaces every text that must stay secret', () => {
    expect(failureText({ code: 128, stderr: `remote: no access for Basic ${BASIC} of ${SECRET}` }, [SECRET, BASIC])).toBe(
      'exit 128: remote: no access for Basic [credential] of [credential]'
    )
  })

  it('writes one space for every run of control characters', () => {
    expect(failureText({ code: 1, stderr: 'error: one\r\n\u001b[31mtwo\u0000\u007f\u009fthree' }, [])).toBe(
      'exit 1: error: one [31mtwo three'
    )
  })

  it('keeps the end of what was said, by the most characters it may hold', () => {
    const said = `${'a'.repeat(MIRROR_ERROR_CHARACTERS)}${'b'.repeat(MIRROR_ERROR_CHARACTERS)}`
    expect(failureText({ code: 1, stderr: said }, [])).toBe(`exit 1: ${'b'.repeat(MIRROR_ERROR_CHARACTERS)}`)
  })

  it('holds at most a thousand characters of what was said', () => {
    expect(MIRROR_ERROR_CHARACTERS).toBe(1000)
  })

  it.each(['\u202e', '\u2066', '\u200f', '\u061c'])('writes one space for the bidirectional control %s', (character) => {
    expect(failureText({ code: 1, stderr: `a${character}b` }, [])).toBe('exit 1: a b')
  })

  it.each(['\u200b', '\u200d', '\u2060', '\ufeff'])('writes one space for the zero-width character %s', (character) => {
    expect(failureText({ code: 1, stderr: `a${character}b` }, [])).toBe('exit 1: a b')
  })

  it.each(['\u2028', '\u2029'])('writes one space for the separator %s', (character) => {
    expect(failureText({ code: 1, stderr: `a${character}b` }, [])).toBe('exit 1: a b')
  })

  it.each(['\u{e0041}', '\u{e0000}'])('writes one space for the tag character %s', (character) => {
    expect(failureText({ code: 1, stderr: `a${character}b` }, [])).toBe('exit 1: a b')
  })

  it.each(['\ufe0f', '\u3164'])('writes one space for the invisible character %s', (character) => {
    expect(failureText({ code: 1, stderr: `a${character}b` }, [])).toBe('exit 1: a b')
  })

  it('writes one space for a lone surrogate', () => {
    expect(failureText({ code: 1, stderr: 'a\ud800b' }, [])).toBe('exit 1: a b')
  })

  it('keeps a letter of another script and an emoji as they are', () => {
    expect(failureText({ code: 1, stderr: 'ü Ω \u{1f600}' }, [])).toBe('exit 1: ü Ω \u{1f600}')
  })

  it('removes a low surrogate the cut at 1,000 characters leaves at the start, and the space after it', () => {
    expect(failureText({ code: 1, stderr: `\u{1f600} ${'b'.repeat(MIRROR_ERROR_CHARACTERS - 2)}` }, [])).toBe(
      `exit 1: ${'b'.repeat(MIRROR_ERROR_CHARACTERS - 2)}`
    )
  })

  it('replaces a secret before it replaces anything else', () => {
    expect(failureText({ code: 1, stderr: 'to\u200bken' }, ['to\u200bken'])).toBe('exit 1: [credential]')
  })
})

describe('the code of what was thrown while a mirror ran', () => {
  it("is the error's own message when that is a code", () => {
    expect(failureCode(new Error('git-timed-out'))).toBe('git-timed-out')
  })

  it('is mirror-failed for a message of any other content', () => {
    expect(failureCode(new Error(`connect ECONNREFUSED with ${SECRET}`))).toBe('mirror-failed')
  })

  it('is mirror-failed for what is no error', () => {
    expect(failureCode('git-timed-out')).toBe('mirror-failed')
  })
})
