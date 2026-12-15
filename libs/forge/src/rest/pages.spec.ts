import type { HostRest } from './transport'
import { describe, expect, it } from '@hyperfrontend/testing'
import { everyRecord, firstRecord } from './pages'

const LIST = { path: '/pulls', query: [['state', 'open']], size: { name: 'limit', count: 2, fewer: 1 }, absent: [] } as const

// how: A host that answers each page of a script, by the number asked for, and keeps what it was asked.
function scripted(pages: readonly unknown[], link: string | null = null): { readonly rest: HostRest; readonly asked: string[] } {
  const asked: string[] = []
  const rest: HostRest = async ({ path }) => {
    asked.push(path)
    const page = pages[asked.length - 1]
    return page === null
      ? null
      : { status: 200, headers: new Headers(link === null ? {} : { link }), text: JSON.stringify(page ?? [{}, {}]) }
  }
  return { rest, asked }
}

describe('everyRecord', () => {
  it('asks for pages by number, at the length it names', async () => {
    const { rest, asked } = scripted([[{ id: 1 }, { id: 2 }], [{ id: 3 }]])
    await everyRecord(rest, LIST)
    expect(asked).toEqual(['/pulls?state=open&limit=2&page=1', '/pulls?state=open&limit=2&page=2'])
  })

  it('reads on while pages come full where the host names no next page', async () => {
    const { rest } = scripted([[{ id: 1 }, { id: 2 }], [{ id: 3 }]])
    expect(await everyRecord(rest, LIST)).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }])
  })

  it('ends at a full page the host names no next one after', async () => {
    const { rest, asked } = scripted([[{ id: 1 }, { id: 2 }]], '<https://example.com/?page=1>; rel="last"')
    await everyRecord(rest, LIST)
    expect(asked).toHaveLength(1)
  })

  it('passes over an entry that is no record and still counts it for a full page', async () => {
    const { rest } = scripted([[null, { id: 2 }], [{ id: 3 }]])
    expect(await everyRecord(rest, LIST)).toEqual([{ id: 2 }, { id: 3 }])
  })

  it('asks a route without pages once', async () => {
    const { rest, asked } = scripted([[{ id: 1 }, { id: 2 }, { id: 3 }]])
    await everyRecord(rest, { ...LIST, size: null })
    expect(asked).toEqual(['/pulls?state=open'])
  })

  it('reads a list that is not there as one that holds nothing', async () => {
    expect(await everyRecord(scripted([null]).rest, LIST)).toEqual([])
  })

  it('rejects an answer that is no list', async () => {
    await expect(everyRecord(scripted([{ message: 'hello' }]).rest, LIST)).rejects.toMatchObject({ kind: 'unavailable' })
  })

  it('reads on past a full page whose link header is about something else', async () => {
    const { rest, asked } = scripted([[{ id: 1 }, { id: 2 }], []], '<https://cdn.example.com/a.css>; rel="preload"')
    await everyRecord(rest, LIST)
    expect(asked).toHaveLength(2)
  })

  it('rejects, rather than answer part of a list, past ten thousand records', async () => {
    const { rest, asked } = scripted([], '<https://example.com/?page=2>; rel="next"')
    const error = await everyRecord(rest, { ...LIST, size: { name: 'limit', count: 100, fewer: 10 } }).catch((reason: unknown) => reason)
    expect({ error, asked: asked.length }).toEqual({
      error: expect.objectContaining({ kind: 'unavailable', detail: 'too-many-records' }),
      asked: 100,
    })
  })
})

describe('firstRecord', () => {
  it('asks for no page after the one that holds the record', async () => {
    const { rest, asked } = scripted([[{ id: 1 }, { id: 2 }]])
    const found = await firstRecord(rest, LIST, (row) => row['id'] === 1)
    expect({ found, asked: asked.length }).toEqual({ found: { id: 1 }, asked: 1 })
  })
})
