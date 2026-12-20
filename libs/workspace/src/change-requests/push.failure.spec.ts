import { forgeError } from '@hyperfrontend/forge'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { describe, expect, it } from '@hyperfrontend/testing'
import { failureOf } from './push'

describe('failureOf', () => {
  it.each([
    [
      'a refusal, by its message',
      forgeError('refused', 'Forgejo answered 401: bad token', { detail: '401' }),
      'the host refused to open the change request: Forgejo answered 401: bad token',
    ],
    [
      'a wait the host asked for, by its code',
      forgeError('limited', 'wait', { detail: '429' }),
      'the host did not answer (429); run hf push again to open it',
    ],
    [
      'no answer without a code, by its kind',
      forgeError('unavailable', 'no answer'),
      'the host did not answer (unavailable); run hf push again to open it',
    ],
    ['any other failure, by its message', createError('spawn git ENOENT'), 'could not open the change request: spawn git ENOENT'],
    ['a value thrown that is no error, as text', 'gone', 'could not open the change request: gone'],
  ])('says %s', (_, error, line) => {
    expect(failureOf(error)).toBe(line)
  })
})
