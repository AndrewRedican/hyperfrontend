/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostRecord } from './record'
import type { HostRest } from './transport'
import { forgeError } from '../error'
import { jsonOf } from './answer'
import { idAt, valueAt } from './record'

/**
 * Builds the test that a note was written by the user the token belongs to, which the host is asked for.
 *
 * @param rest - Makes a call.
 * @param author - The member of a note that holds who wrote it.
 * @param scope - What the token needs to be told its own user, in the host's word.
 * @returns The test of a listed note.
 */
export async function writtenByToken(rest: HostRest, author: string, scope: string): Promise<(row: HostRecord) => boolean> {
  const answer = await rest({ method: 'GET', path: '/user', fromRoot: true, absent: [403] })
  if (answer === null) {
    throw forgeError('refused', `A note is known by its author, and the token may not read its own user: it needs the scope ${scope}.`, {
      detail: `scope ${scope}`,
    })
  }
  const own = idAt(jsonOf(answer), 'id')
  return (row) => `${valueAt(row, author, 'id')}` === own
}
