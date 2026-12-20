import type { ChangeRequest, ChangeRequests } from '@hyperfrontend/forge'
import { absent, forgeError, present } from '@hyperfrontend/forge'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { promiseReject } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { describe, expect, it } from '@hyperfrontend/testing'
import { mergesOf } from './merges'

/** The commit of the cases. */
const COMMIT = 'a'.repeat(40)

/** A merged change request. */
const MERGED: ChangeRequest = {
  id: '217',
  url: 'https://ci.example/pulls/217',
  title: 'Forge service',
  state: 'merged',
  head: { branch: 'feature', commit: 'b'.repeat(40), fork: false },
  base: { branch: 'main' },
  labels: [],
}

/**
 * Change requests whose lookup by commit answers as given.
 *
 * @param forCommit - The lookup
 * @returns The contract, every other member unused
 */
function changesWith(forCommit: ChangeRequests['forCommit']): ChangeRequests {
  const unused = async (): Promise<never> => {
    throw createError('not asked')
  }
  return { open: unused, find: unused, get: unused, setNote: unused, forCommit }
}

/**
 * Looks a commit up, collecting what is said.
 *
 * @param changes - The capability
 * @returns The link and the notices
 */
async function looked(changes: Parameters<typeof mergesOf>[0]): Promise<{ link: unknown; notices: string[] }> {
  const notices: string[] = []
  const link = await mergesOf(changes, COMMIT, (message) => notices.push(message))
  return { link, notices }
}

describe('mergesOf', () => {
  it('links the change request whose merge made the commit, asking for that commit', async () => {
    const asked: string[] = []
    const changes = present(changesWith(async (commit) => (asked.push(commit), MERGED)))
    expect({ ...(await looked(changes)), asked }).toEqual({ link: { id: '217', title: 'Forge service' }, notices: [], asked: [COMMIT] })
  })

  it('links nothing and says nothing for a commit that merged no change request', async () => {
    expect(await looked(present(changesWith(async () => null)))).toEqual({ link: null, notices: [] })
  })

  it('links nothing and says why where the host has no change requests to ask', async () => {
    expect(await looked(absent('no token'))).toEqual({ link: null, notices: ['the merged change request is not recorded: no token'] })
  })

  it('links nothing and says why where the lookup fails', async () => {
    const changes = present(
      changesWith(async () => {
        throw forgeError('unavailable', 'GET /commits answered 502')
      })
    )
    expect(await looked(changes)).toEqual({ link: null, notices: ['the merged change request is not recorded: GET /commits answered 502'] })
  })

  it('links nothing and says what was thrown where the lookup rejects with something other than an error', async () => {
    const changes = present(changesWith(() => promiseReject('gone')))
    expect(await looked(changes)).toEqual({ link: null, notices: ['the merged change request is not recorded: gone'] })
  })
})
