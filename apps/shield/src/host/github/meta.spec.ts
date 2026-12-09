import { describe, expect, it } from '@hyperfrontend/testing'
import { githubMetaRanges, githubRanges } from './meta'

/**
 * Builds a transport that answers every request alike and records what it was asked.
 *
 * @param status - The status it answers.
 * @param body - The body it answers.
 * @param asked - Where each URL asked is recorded.
 * @returns The transport.
 */
const answering =
  (status: number, body: string, asked: string[] = []) =>
  async (url: string): Promise<Response> => {
    asked.push(url)
    return new Response(body, { status })
  }

describe('githubRanges', () => {
  it('reads the ranges of the groups asked for', () => {
    expect(
      githubRanges('{"actions":["203.0.113.0/24"],"hooks":["198.51.100.0/24"],"web":["2001:db8::/32"]}', ['actions', 'hooks'])?.map(
        (range) => range.text
      )
    ).toEqual(['203.0.113.0/24', '198.51.100.0/24'])
  })

  it('leaves out an entry that is no range', () => {
    expect(githubRanges('{"actions":["203.0.113.0/24","nonsense",7]}', ['actions'])?.map((range) => range.text)).toEqual(['203.0.113.0/24'])
  })

  it('reads nothing from a document without the groups', () => {
    expect(githubRanges('{"web":[]}', ['actions'])).toBeNull()
  })

  it('reads nothing from a document that is no object', () => {
    expect(githubRanges('null', ['actions'])).toBeNull()
  })
})

describe('githubMetaRanges', () => {
  it('asks for the meta document under the API origin', async () => {
    const asked: string[] = []
    await githubMetaRanges({ api: 'https://api.test', groups: ['actions'], fetch: answering(200, '{"actions":[]}', asked) })(
      new AbortController().signal
    )
    expect(asked).toEqual(['https://api.test/meta'])
  })

  it('resolves with the ranges read', async () => {
    const ranges = await githubMetaRanges({
      api: 'https://api.test',
      groups: ['actions'],
      fetch: answering(200, '{"actions":["203.0.113.0/24"]}'),
    })(new AbortController().signal)
    expect(ranges.map((range) => range.text)).toEqual(['203.0.113.0/24'])
  })

  it('rejects an answer other than 200', async () => {
    await expect(
      githubMetaRanges({ api: 'https://api.test', groups: ['actions'], fetch: answering(503, '') })(new AbortController().signal)
    ).rejects.toThrow("GitHub's meta document answered 503")
  })

  it('rejects a document without the groups', async () => {
    await expect(
      githubMetaRanges({ api: 'https://api.test', groups: ['actions'], fetch: answering(200, '{}') })(new AbortController().signal)
    ).rejects.toThrow('holds none of the groups')
  })
})
