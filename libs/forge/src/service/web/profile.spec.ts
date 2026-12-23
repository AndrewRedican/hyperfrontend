import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { ORIGIN, OWNED, startOwned } from '../__test-utils__/owner'
import { profileIdOf } from '../registry/profiles'

const FORM = { Origin: ORIGIN, 'Content-Type': 'application/x-www-form-urlencoded' }

describe('the profile page and the token forms', () => {
  const temp = useTempDir()

  it('sends nobody to sign in', async () => {
    const { forge } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/profile')
    await forge.stop()
    expect({ status: answer.status, location: answer.headers.get('location') }).toEqual({
      status: 303,
      location: '/-/auth/sign-in?return_to=/-/profile',
    })
  })

  it("shows an owner's profile, their tokens and the admin choice", async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, 'name=laptop+%3Cone%3E&scope=read&days=30')
    const answer = await forge.send('GET', '/-/profile', { Cookie: owner })
    await forge.stop()
    expect([
      answer.headers.get('content-security-policy'),
      answer.body.includes(
        '<li class="row"><span class="name">Every repository of this instance</span><span class="meta"><span class="chip">Owner</span></span></li>'
      ),
      answer.body.includes('<td>laptop &lt;one&gt;</td><td>git:read</td>'),
      answer.body.includes('<option value="admin">admin</option>'),
      answer.body.includes(`<dt>Profile id</dt><dd><code>${profileIdOf('https://one.test', 'owner-1')}</code></dd>`),
    ]).toEqual([
      "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      true,
      true,
      true,
      true,
    ])
  })

  it('keeps a profile out of every search engine and every shared cache', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/profile', { Cookie: owner })
    await forge.stop()
    expect([
      answer.headers.get('x-robots-tag'),
      answer.headers.get('cache-control'),
      answer.body.includes('<meta name="robots" content="noindex">'),
    ]).toEqual(['noindex', 'private, no-cache', true])
  })

  it('heads a profile with the name the provider gave, escaped, beside the mark of the person', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice', { name: 'Alice <A>' })
    const answer = await forge.send('GET', '/-/profile', { Cookie: alice })
    await forge.stop()
    expect(answer.body).toMatch(/<div class="profile"><svg class="tm[^>]*>.*?<\/svg><div><h1>Alice &lt;A&gt;<\/h1>/)
  })

  it('says how the instance knows a person: by their issuer and their subject there', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await forge.send('GET', '/-/profile', { Cookie: alice })
    await forge.stop()
    expect(answer.body).toContain('<dt>Issuer</dt><dd><code>https://one.test</code></dd><dt>Subject</dt><dd><code>alice</code></dd>')
  })

  it('shows a profile whose record is gone without a name', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const id = profileIdOf('https://one.test', 'owner-1')
    const stored = await forge.stores.metadata.get('forge', 'profiles', id)
    await forge.stores.metadata.delete('forge', 'profiles', id, stored?.version as number)
    const answer = await forge.send('GET', '/-/profile', { Cookie: owner })
    await forge.stop()
    expect(answer.body).toContain('<h1>Your profile</h1>')
  })

  it('says nothing is shared with a person who collaborates on nothing, and that they have no token', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await forge.send('GET', '/-/profile', { Cookie: alice })
    await forge.stop()
    expect([
      answer.body.includes('<p class="note">Nothing is shared with you yet.</p>'),
      answer.body.includes('<p class="note">No token yet. A token is what Git asks for as a password.</p>'),
    ]).toEqual([true, true])
  })

  it('offers a token for as many days as the instance lets one live', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/profile', { Cookie: owner })
    await forge.stop()
    expect(answer.body).toContain('<input name="days" type="number" min="1" max="366" value="90" required>')
  })

  it.each([
    ['the profile', 'GET', '/-/profile', undefined],
    ['the page of a new token', 'POST', '/-/tokens', 'name=ci&scope=read&days=7'],
  ])('shows %s in the scheme the cookie keeps, with the switch that returns to the profile', async (_name, method, path, form) => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send(method, path, { ...FORM, Cookie: `${owner}; forge-look=dark` }, form)
    await forge.stop()
    expect([
      answer.body.includes('<html lang="en" data-look="dark">'),
      answer.body.includes('href="/-/prefer?look=auto&amp;back=%2F-%2Fprofile"'),
    ]).toEqual([true, true])
  })

  it("lists a collaborator's repositories and offers no admin token", async () => {
    const { forge, owner, api, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    await api('PUT', '/repositories/acme/widgets', owner, { visibility: 'private', defaultBranch: 'main' })
    await api('PUT', `/repositories/acme/widgets/collaborators/${profileIdOf('https://one.test', 'alice')}`, owner, { access: 'write' })
    const answer = await forge.send('GET', '/-/profile', { Cookie: alice })
    await forge.stop()
    expect([
      answer.body.includes(
        '<li class="row"><a class="name" href="/acme/widgets">acme/widgets</a><span class="meta"><span class="chip">You may write</span></span></li>'
      ),
      answer.body.includes('value="admin"'),
    ]).toEqual([true, false])
  })

  it('shows a new token once and never keeps the page', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, 'name=ci&scope=write&days=7')
    await forge.stop()
    expect({
      status: answer.status,
      cache: answer.headers.get('cache-control'),
      robots: answer.headers.get('x-robots-tag'),
      token: /<div class="clone"><code data-copy>forge_[A-Za-z0-9_-]{43}<\/code><\/div>/.test(answer.body),
    }).toEqual({
      status: 200,
      cache: 'no-store',
      robots: 'noindex',
      token: true,
    })
  })

  it('names the page of a new token, and leads back to the profile', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, 'name=ci&scope=write&days=7')
    await forge.stop()
    expect([
      answer.body.includes('<title>New token · Spec Forge</title>'),
      answer.body.includes('<p><a href="/-/profile">Back to your profile</a></p>'),
    ]).toEqual([true, true])
  })

  it.each([
    ['no name', 'scope=read&days=7', 400],
    ['no scope', 'name=ci&days=7', 400],
    ['a name with a control character', 'name=a%07b&scope=read&days=7', 400],
    ['a scope nobody names', 'name=ci&scope=all&days=7', 400],
    ['no days', 'name=ci&scope=read', 400],
    ['days past the limit', 'name=ci&scope=read&days=367', 400],
  ])('refuses a token of %s', async (_name, form, status) => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, form)
    await forge.stop()
    expect(answer.status).toBe(status)
  })

  it('refuses a form of another media type', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/tokens', { Origin: ORIGIN, Cookie: owner, 'Content-Type': 'text/plain' }, 'name=ci')
    await forge.stop()
    expect(answer.status).toBe(415)
  })

  it('refuses a form without a content type', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/tokens', { Origin: ORIGIN, Cookie: owner }, 'name=ci')
    await forge.stop()
    expect(answer.status).toBe(415)
  })

  it('refuses a token to a profile that collaborates on nothing', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await forge.send('POST', '/-/tokens', { ...FORM, Cookie: alice }, 'name=ci&scope=read&days=7')
    await forge.stop()
    expect(answer.status).toBe(403)
  })

  it('refuses a token past the live limit', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path, settings: { ...OWNED, limits: { tokens: 1 } } })
    await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, 'name=a&scope=read&days=7')
    const answer = await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, 'name=b&scope=read&days=7')
    await forge.stop()
    expect(answer.status).toBe(409)
  })

  it('refuses a form without a session', async () => {
    const { forge } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/tokens', FORM, 'name=ci&scope=read&days=7')
    await forge.stop()
    expect(answer.status).toBe(401)
  })

  it("revokes one of the person's own tokens and answers another's with the 404", async () => {
    const { forge, owner, api } = await startOwned({ dataDir: temp.path })
    await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, 'name=ci&scope=read&days=7')
    const listed = JSON.parse((await api('GET', '/tokens', owner)).body) as { tokens: { id: string }[] }
    const id = listed.tokens[0]?.id as string
    const revoked = await forge.send('POST', `/-/tokens/${id}/revoke`, { Origin: ORIGIN, Cookie: owner })
    const again = await forge.send('POST', `/-/tokens/${id}/revoke`, { Origin: ORIGIN, Cookie: owner })
    await forge.stop()
    expect({ revoked: [revoked.status, revoked.headers.get('location')], again: again.status }).toEqual({
      revoked: [303, '/-/profile'],
      again: 404,
    })
  })

  it('counts ten tokens an hour per person', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path, settings: { ...OWNED, limits: { tokens: 100 } } })
    const statuses: number[] = []
    for (let index = 0; index < 11; index++)
      statuses.push((await forge.send('POST', '/-/tokens', { ...FORM, Cookie: owner }, `name=t${index}&scope=read&days=1`)).status)
    await forge.stop()
    expect(statuses.slice(-2)).toEqual([200, 429])
  })

  it('shows the deletion form to a person who is no owner', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await forge.send('GET', '/-/profile', { Cookie: alice })
    await forge.stop()
    expect(answer.body).toContain('<form class="inline" method="post" action="/-/profile/delete">')
  })

  it('shows no deletion form to an owner', async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('GET', '/-/profile', { Cookie: owner })
    await forge.stop()
    expect(answer.body).not.toContain('/-/profile/delete')
  })

  it("deletes the person's own profile and sends them to the home page", async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await forge.send('POST', '/-/profile/delete', { ...FORM, Cookie: alice }, 'confirm=yes')
    const profile = await forge.stores.metadata.get('forge', 'profiles', profileIdOf('https://one.test', 'alice'))
    await forge.stop()
    expect({
      status: answer.status,
      location: answer.headers.get('location'),
      cache: answer.headers.get('cache-control'),
      profile,
    }).toEqual({ status: 303, location: '/', cache: 'no-store', profile: null })
  })

  it('refuses a deletion without the confirmation', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await forge.send('POST', '/-/profile/delete', { ...FORM, Cookie: alice }, 'confirm=no')
    await forge.stop()
    expect(answer.status).toBe(400)
  })

  it("refuses an owner's deletion", async () => {
    const { forge, owner } = await startOwned({ dataDir: temp.path })
    const answer = await forge.send('POST', '/-/profile/delete', { ...FORM, Cookie: owner }, 'confirm=yes')
    await forge.stop()
    expect(answer.status).toBe(409)
  })

  it('refuses a deletion posted from another origin', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    await forge.send('POST', '/-/profile/delete', { ...FORM, Origin: 'https://elsewhere.example', Cookie: alice }, 'confirm=yes')
    const profile = await forge.stores.metadata.get('forge', 'profiles', profileIdOf('https://one.test', 'alice'))
    await forge.stop()
    expect(profile?.value).toEqual(expect.objectContaining({ subject: 'alice' }))
  })

  it('leaves the session that posted it revoked', async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    await forge.send('POST', '/-/profile/delete', { ...FORM, Cookie: alice }, 'confirm=yes')
    const answer = await forge.send('POST', '/-/tokens', { ...FORM, Cookie: alice }, 'name=ci&scope=read&days=7')
    await forge.stop()
    expect(answer.status).toBe(401)
  })

  it("clears the session's cookie on its answer", async () => {
    const { forge, person } = await startOwned({ dataDir: temp.path })
    const alice = await person('alice')
    const answer = await forge.send('POST', '/-/profile/delete', { ...FORM, Cookie: alice }, 'confirm=yes')
    await forge.stop()
    const line = answer.headers.get('set-cookie') ?? ''
    expect({ cookie: line.slice(0, line.indexOf(';')), cleared: line.includes('Max-Age=0') }).toEqual({
      cookie: `${alice.slice(0, alice.indexOf('='))}=`,
      cleared: true,
    })
  })
})
