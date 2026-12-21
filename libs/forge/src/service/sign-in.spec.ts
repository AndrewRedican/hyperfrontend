import type { ForgeSettings } from './settings'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { ONE, OWNED, shownToken, startOwned } from './__test-utils__/owner'
import { signIn } from './__test-utils__/service'
import { memoryStores } from './__test-utils__/stores'
import { profileIdOf } from './registry/profiles'

const TWO = { name: 'two', issuer: 'https://two.test' } as const

const BOTH: ForgeSettings = {
  ...OWNED,
  owners: [...OWNED.owners, { issuer: TWO.issuer, subject: 'owner-2' }],
  signIn: [
    ...OWNED.signIn,
    { name: 'two', label: 'Two', issuer: TWO.issuer, clientId: 'forge', scopes: ['openid'], variable: 'FORGE_TWO_SECRET' },
  ],
}

const ENV = { FORGE_TWO_SECRET: 'a-client-secret' }

describe('sign-in', () => {
  const temp = useTempDir()

  it('sends the chooser of one provider on to it, keeping return_to', async () => {
    const { forge } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/auth/sign-in?return_to=/acme')
    await forge.stop()
    expect({ status: answer.status, location: answer.headers.get('location') }).toEqual({
      status: 303,
      location: '/-/auth/one/sign-in?return_to=%2Facme',
    })
  })

  it('sends the chooser of one provider on without return_to', async () => {
    const { forge } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/auth/sign-in')
    await forge.stop()
    expect(answer.headers.get('location')).toBe('/-/auth/one/sign-in')
  })

  it('lists two providers by their labels, each a way in that keeps return_to', async () => {
    const { forge } = await startOwned({ dataDir: temp.path, settings: BOTH, env: ENV })
    const answer = await forge.send('GET', '/-/auth/sign-in?return_to=/x')
    await forge.stop()
    expect(answer.body).toContain(
      '<ul class="rows"><li class="row"><a class="name" href="/-/auth/one/sign-in?return_to=%2Fx"><span>One</span></a></li><li class="row"><a class="name" href="/-/auth/two/sign-in?return_to=%2Fx"><span>Two</span></a></li></ul>'
    )
  })

  it('lists two providers without return_to when none was asked for', async () => {
    const { forge } = await startOwned({ dataDir: temp.path, settings: BOTH, env: ENV })
    const answer = await forge.send('GET', '/-/auth/sign-in')
    await forge.stop()
    expect(answer.body).toContain('<a class="name" href="/-/auth/two/sign-in"><span>Two</span></a>')
  })

  it('offers no link to the sign-in above the list of providers, which is the sign-in', async () => {
    const { forge } = await startOwned({ dataDir: temp.path, settings: BOTH, env: ENV })
    const answer = await forge.send('GET', '/-/auth/sign-in?return_to=%2F')
    await forge.stop()
    expect(answer.body).not.toContain('>Sign in</a>')
  })

  it("escapes a provider's label and the return_to it carries", async () => {
    const settings = {
      ...BOTH,
      signIn: BOTH.signIn.map((provider) => (provider.name === 'two' ? { ...provider, label: 'Two & <more>' } : provider)),
    }
    const { forge } = await startOwned({ dataDir: temp.path, settings, env: ENV })
    const answer = await forge.send('GET', `/-/auth/sign-in?return_to=${encodeURIComponent(`/it's"><b>`)}`)
    await forge.stop()
    expect(answer.body).toContain(
      '<a class="name" href="/-/auth/two/sign-in?return_to=%2Fit&#39;s%22%3E%3Cb%3E"><span>Two &amp; &lt;more&gt;</span></a>'
    )
  })

  it('answers the list of providers as a page of the instance that no search engine and no shared cache keeps', async () => {
    const { forge } = await startOwned({ dataDir: temp.path, settings: BOTH, env: ENV })
    const answer = await forge.send('GET', '/-/auth/sign-in', { Cookie: 'forge-look=dark' })
    await forge.stop()
    expect({
      status: answer.status,
      policy: answer.headers.get('content-security-policy'),
      robots: answer.headers.get('x-robots-tag'),
      cache: answer.headers.get('cache-control'),
      head: answer.body.includes('<meta name="robots" content="noindex">'),
      title: answer.body.includes('<title>Sign in · Spec Forge</title>'),
      look: answer.body.includes('<html lang="en" data-look="dark">'),
    }).toEqual({
      status: 200,
      policy:
        "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      robots: 'noindex',
      cache: 'private, no-cache',
      head: true,
      title: true,
      look: true,
    })
  })

  it('signs two people in through two issuers to two profiles, each flow with its own cookie', async () => {
    const { forge, issuers } = await startOwned({ dataDir: temp.path, settings: BOTH, env: ENV })
    const begun = await forge.send('GET', '/-/auth/two/sign-in')
    await signIn(forge, issuers, TWO, { sub: 'carol' })
    const profiles = (await forge.stores.metadata.list('forge', 'profiles')).data.map((document) => document.id).sort()
    await forge.stop()
    expect({ cookie: begun.headers.getSetCookie()[0]?.split('=')[0], profiles }).toEqual({
      cookie: 'sign-in-two',
      profiles: [profileIdOf(ONE.issuer, 'owner-1'), profileIdOf(TWO.issuer, 'carol')].sort(),
    })
  })

  it("gives an owner of the second provider the owner's API", async () => {
    const { forge, issuers, api } = await startOwned({ dataDir: temp.path, settings: BOTH, env: ENV })
    const second = await signIn(forge, issuers, TWO, { sub: 'owner-2' })
    const answer = await api('GET', '/status', second)
    await forge.stop()
    expect(answer.status).toBe(200)
  })

  it('refuses a sign-in without a subject', async () => {
    const { forge, issuers } = await startOwned({ dataDir: temp.path })
    const refused = await signIn(forge, issuers, ONE, { sub: 'a b' }).catch((error: Error) => error.message)
    await forge.stop()
    expect(refused).toContain('the sign-in was not completed: 403')
  })

  it('refuses a new profile past the limit and lets an owner in', async () => {
    const { forge, issuers } = await startOwned({ dataDir: temp.path, settings: { ...OWNED, limits: { profiles: 1 } } })
    const refused = await signIn(forge, issuers, ONE, { sub: 'alice' }).catch((error: Error) => error.message)
    await forge.stop()
    expect(refused).toContain('403')
  })

  it('keeps a name and an email as the profile reads them', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    await person('alice', { name: '\u0007Alice\u0085 Smith', email: 'alice@example.com' })
    await person('bob', { preferred_username: 'b'.repeat(120), email: `${'b'.repeat(250)}@x.example` })
    await person('carol', { name: '\u0007' })
    await person('alice', { name: 'Alice Jones' })
    const profiles = (await forge.stores.metadata.list('forge', 'profiles')).data.map(
      (document) => document.value as Record<string, unknown>
    )
    await forge.stop()
    expect(profiles.map((profile) => [profile['subject'], profile['name'], profile['email']]).sort()).toEqual([
      ['alice', 'Alice Jones', null],
      ['bob', 'b'.repeat(100), null],
      ['carol', null, null],
      ['owner-1', 'Owner', null],
    ])
  })

  it('audits a sign-in with the provider as its credential', async () => {
    const { forge } = await startOwned({ dataDir: temp.path })
    const records = await forge.stores.audit.read('forge')
    await forge.stop()
    expect(records.data[0]).toEqual(
      expect.objectContaining({
        action: 'sign-in',
        actor: expect.objectContaining({
          issuer: ONE.issuer,
          subject: 'owner-1',
          credential: expect.objectContaining({ kind: 'sign-in', id: 'one' }),
        }),
        detail: { created: true, provider: 'one' },
      })
    )
  })

  it('refuses a token and a session of a provider taken out of the settings', async () => {
    const stores = memoryStores(() => 1765238400000)
    const first = await startOwned({ dataDir: temp.path, settings: BOTH, env: ENV, stores })
    const carol = await signIn(first.forge, first.issuers, TWO, { sub: 'owner-2' })
    const made = await first.forge.send(
      'POST',
      '/-/tokens',
      { Cookie: carol, Origin: 'http://127.0.0.1:8080', 'Content-Type': 'application/x-www-form-urlencoded' },
      'name=ci&scope=admin&days=30'
    )
    const token = shownToken(made.body) as string
    await first.forge.stop()
    const second = await startOwned({ dataDir: temp.path, stores })
    const byToken = await second.api('GET', '/status', `Bearer ${token}`)
    const bySession = await second.api('GET', '/status', carol)
    second.forge.clock.now += 300001
    const rotated = await second.forge.send('GET', '/-/profile', { Cookie: carol })
    await second.forge.stop()
    expect({ token: byToken.status, session: bySession.status, rotated: rotated.status }).toEqual({
      token: 401,
      session: 403,
      rotated: 401,
    })
  })

  it('signs out and clears the session', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/auth/sign-out', { Cookie: owner, Origin: 'http://127.0.0.1:8080' })
    await forge.stop()
    expect({ status: answer.status, location: answer.headers.get('location') }).toEqual({ status: 303, location: '/' })
  })

  it('counts each sign-in it begins against the address', async () => {
    const { forge } = await startOwned({ dataDir: temp.path, env: { FORGE_SIGN_INS_PER_HOUR: '10' } })
    const statuses: number[] = []
    for (let index = 0; index < 10; index++) statuses.push((await forge.send('GET', '/-/auth/one/sign-in')).status)
    await forge.stop()
    expect(statuses.slice(-2)).toEqual([302, 429])
  })

  it('refuses a callback while the lease is lost', async () => {
    const { forge } = await startOwned({ dataDir: temp.path })
    forge.clock.now += 30001
    const answer = await forge.send('GET', '/-/auth/one/callback?code=x&state=y')
    await forge.stop()
    expect(answer.status).toBe(503)
  })
})
