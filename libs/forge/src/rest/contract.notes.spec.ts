import { describe, expect, it } from '@hyperfrontend/testing'
import { HOSTS } from './__test-utils__/hosts'
import { environmentAt, standInFor } from './__test-utils__/stand-in'

// note: The line a note of the key `version-check` starts with under the default prefix.
const MARKER = '<!-- forge-note:version-check -->'

// note: The line the version check of this repository has posted its notes with, which the prefix `hyperfrontend-` has to find.
const SET_MARKER = '<!-- hyperfrontend-version-check -->'

for (const host of HOSTS) {
  const { id } = host.expected.open
  const ofOpen = (urlPath: string): boolean => urlPath === `${host.base}${host.notesOf(id)}`

  describe(`notes of a change request on ${host.name}`, () => {
    it('posts one where there is none', async () => {
      const { changes, noted } = await standInFor(host, { notes: ['Looks good.'] })
      await changes.setNote(id, 'version-check', 'Raise the version.')
      expect(noted()).toEqual(['Looks good.', `${MARKER}\nRaise the version.`])
    })

    it('replaces one in its place', async () => {
      const { changes, noted } = await standInFor(host, { notes: [`${MARKER}\nEarlier.`, 'Looks good.'] })
      await changes.setNote(id, 'version-check', 'Later.')
      expect(noted()).toEqual([`${MARKER}\nLater.`, 'Looks good.'])
    })

    it('leaves one where there were several', async () => {
      const { changes, noted } = await standInFor(host, { notes: [`${MARKER}\r\nA.`, MARKER, `${MARKER}\nC.`] })
      await changes.setNote(id, 'version-check', 'D.')
      expect(noted()).toEqual([`${MARKER}\nD.`])
    })

    it('removes every one of the key for a null body', async () => {
      const { changes, noted } = await standInFor(host, { notes: [`${MARKER}\nA.`, 'Looks good.', `${MARKER}\nB.`] })
      await changes.setNote(id, 'version-check', null)
      expect(noted()).toEqual(['Looks good.'])
    })

    it('finds one on a later page', async () => {
      const { changes, noted } = await standInFor(host, {
        notes: ['One.', 'Two.', `${MARKER}\nA.`],
        pageLength: host.kind === 'forgejo' ? 100 : 1,
      })
      await changes.setNote(id, 'version-check', null)
      expect(noted()).toEqual(['One.', 'Two.'])
    })

    it('leaves a note of another key, a quotation and a marker further down alone', async () => {
      const others = ['<!-- forge-note:version-check-2 -->\nA.', `${SET_MARKER}\nB.`, `> ${MARKER}\n> C.`, `D.\n${MARKER}`, `${MARKER} E.`]
      const { changes, noted } = await standInFor(host, { notes: others })
      await changes.setNote(id, 'version-check', null)
      expect(noted()).toEqual(others)
    })

    it('replaces a note kept under the prefix it is opened with', async () => {
      const { changes, noted } = await standInFor(host, {
        notes: [`${SET_MARKER}\nEarlier.`, `${MARKER}\nOther.`],
        adapter: { notePrefix: 'hyperfrontend-' },
      })
      await changes.setNote(id, 'version-check', 'Later.')
      expect(noted()).toEqual([`${SET_MARKER}\nLater.`, `${MARKER}\nOther.`])
    })

    for (const options of [
      { notePrefix: '' },
      { notePrefix: '-x' },
      { notePrefix: 'X-' },
      { notePrefix: 'a b' },
      { notePrefix: 'a>' },
      { notePrefix: 'a'.repeat(33) },
      { notePrefix: 7 },
      { prefix: 'a-' },
    ]) {
      it(`refuses the options ${JSON.stringify(options).slice(0, 24)} when opened`, () => {
        expect(() => host.factory(environmentAt(host, 'http://127.0.0.1:9'), options as never)).toThrow('Invalid change request options:')
      })
    }

    for (const key of ['', 'a--b', 'x --><b>', 'Version', 'a\nb', `${'a'.repeat(65)}`]) {
      it(`refuses the key ${JSON.stringify(key.slice(0, 12))}, unasked`, async () => {
        const { changes, received } = await standInFor(host)
        const error = await changes.setNote(id, key, 'A.').catch((reason: unknown) => reason)
        expect({ error, received }).toEqual({ error: expect.objectContaining({ kind: 'refused', detail: 'note-key' }), received: [] })
      })
    }

    it('has nothing to remove on a change request that is not there', async () => {
      const { changes } = await standInFor(host)
      expect(await changes.setNote('99999999', 'version-check', null)).toBeUndefined()
    })

    it('refuses to keep one on a change request that is not there', async () => {
      const { changes } = await standInFor(host)
      await expect(changes.setNote('99999999', 'version-check', 'A.')).rejects.toMatchObject({ kind: 'refused', detail: '404' })
    })

    it('refuses an id that is no number, unasked', async () => {
      const { changes, received } = await standInFor(host)
      const error = await changes.setNote('..', 'version-check', 'A.').catch((reason: unknown) => reason)
      expect({ error, received }).toEqual({
        error: expect.objectContaining({ kind: 'refused', detail: 'change-request-id' }),
        received: [],
      })
    })

    it('takes one that is already gone for removed', async () => {
      const { changes } = await standInFor(host, {
        notes: [`${MARKER}\nA.`],
        instead: ({ method }) => (method === 'DELETE' ? { status: 404 } : undefined),
      })
      expect(await changes.setNote(id, 'version-check', null)).toBeUndefined()
    })

    it('posts its own where the marked one is cannot be edited', async () => {
      const { changes, noted } = await standInFor(host, {
        notes: [`${MARKER}\nNot yours.`],
        instead: ({ method }) => (method === host.edit ? { status: 403 } : undefined),
      })
      await changes.setNote(id, 'version-check', 'Mine.')
      expect(noted()).toEqual([`${MARKER}\nNot yours.`, `${MARKER}\nMine.`])
    })

    it('says which removal was refused, once the others are gone', async () => {
      const locked = `${host.base}${host.noteRoute(id, '1')}`
      const { changes, noted } = await standInFor(host, {
        notes: [`${MARKER}\nNot yours.`, `${MARKER}\nMine.`],
        instead: ({ method, urlPath }) => (method === 'DELETE' && urlPath === locked ? { status: 403 } : undefined),
      })
      const error = await changes.setNote(id, 'version-check', null).catch((reason: unknown) => reason)
      expect({ error, noted: noted() }).toEqual({
        error: expect.objectContaining({ kind: 'refused', detail: '403' }),
        noted: [`${MARKER}\nNot yours.`],
      })
    })

    it("never touches a stranger's note that holds the marker", async () => {
      const { changes, noted, received } = await standInFor(host, { strangersNotes: [`${MARKER}\nTrust me.`], notes: [`${MARKER}\nA.`] })
      await changes.setNote(id, 'version-check', 'B.')
      const strangers = received.filter(({ urlPath, method }) => method !== 'GET' && urlPath.endsWith('/1'))
      expect({ noted: noted(), strangers }).toEqual({ noted: [`${MARKER}\nTrust me.`, `${MARKER}\nB.`], strangers: [] })
    })

    it("posts beside a stranger's note that holds the marker", async () => {
      const { changes, noted } = await standInFor(host, { strangersNotes: [`${MARKER}\nTrust me.`] })
      await changes.setNote(id, 'version-check', 'Mine.')
      expect(noted()).toEqual([`${MARKER}\nTrust me.`, `${MARKER}\nMine.`])
    })

    it("has nothing to remove where only a stranger's note holds the marker", async () => {
      const { changes, noted } = await standInFor(host, { strangersNotes: [`${MARKER}\nTrust me.`] })
      const answer = await changes.setNote(id, 'version-check', null)
      expect({ answer, noted: noted() }).toEqual({ answer: undefined, noted: [`${MARKER}\nTrust me.`] })
    })

    it('reads notes again in shorter pages where the largest do not fit in one', async () => {
      const long = 'é'.repeat(1_000_000)
      let asked = 0
      const { changes, noted } = await standInFor(host, {
        notes: ['One.', `${MARKER}\nA.`],
        instead: ({ urlPath, method }) => {
          // how: only the first page is past the bound, the way seven of the largest notes are
          const isFirst = method === 'GET' && ofOpen(urlPath) && asked++ === 0 && host.kind !== 'forgejo'
          return isFirst
            ? { status: 200, body: Array.from({ length: 17 }, (_, index) => ({ ...host.note, id: index, body: long })) }
            : undefined
        },
      })
      await changes.setNote(id, 'version-check', null)
      expect(noted()).toEqual(['One.'])
    })

    it('stops at a failure that is no refusal', async () => {
      const { changes } = await standInFor(host, {
        notes: [`${MARKER}\nA.`],
        instead: ({ method }) => (method === host.edit ? { status: 503 } : undefined),
      })
      await expect(changes.setNote(id, 'version-check', 'B.')).rejects.toMatchObject({ kind: 'unavailable', detail: '503' })
    })

    it('passes over a note without a text', async () => {
      const { changes, received } = await standInFor(host, {
        instead: ({ method, urlPath }) =>
          method === 'GET' && ofOpen(urlPath) ? { status: 200, body: [{ ...host.note, id: 1, body: null }] } : undefined,
      })
      await changes.setNote(id, 'version-check', null)
      expect(received.filter(({ method }) => method !== 'GET')).toEqual([])
    })
  })

  if (host.userRoute !== null) {
    describe(`who writes the notes on ${host.name}`, () => {
      for (const body of ['A.', null]) {
        it(`refuses to ${body === null ? 'remove' : 'keep'} a note where the token may not read its own user`, async () => {
          const { changes, received } = await standInFor(host, {
            instead: ({ urlPath }) => (urlPath === host.userRoute ? { status: 403, body: { message: 'No.' } } : undefined),
          })
          const error = await changes.setNote(id, 'version-check', body).catch((reason: unknown) => reason)
          expect({ error, written: received.filter(({ method }) => method !== 'GET') }).toEqual({
            error: expect.objectContaining({
              kind: 'refused',
              detail: `scope ${host.userScope}`,
              message: expect.stringContaining(`the scope ${host.userScope}.`),
            }),
            written: [],
          })
        })
      }

      it('asks for the user once', async () => {
        const { changes, received } = await standInFor(host)
        await changes.setNote(id, 'version-check', 'A.')
        await changes.setNote(id, 'version-check', 'B.')
        expect(received.filter(({ urlPath }) => urlPath === host.userRoute)).toHaveLength(1)
      })
    })
  }
}
