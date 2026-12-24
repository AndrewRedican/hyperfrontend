import { describe, expect, it } from '@hyperfrontend/testing'
import { BODY_UNREAD, isBodyUnread } from './body-state'

describe('isBodyUnread', () => {
  it('reads an unread body as unread', () => {
    expect(isBodyUnread({ [BODY_UNREAD]: () => true })).toBe(true)
  })

  it('reads a body a reader took as read', () => {
    expect(isBodyUnread({ [BODY_UNREAD]: () => false })).toBe(false)
  })

  it('counts a body without the member as unread', () => {
    expect(isBodyUnread({ length: null })).toBe(true)
  })

  it('counts a body whose member throws as unread', () => {
    const body = {
      get [BODY_UNREAD](): never {
        throw new Error('no')
      },
    }
    expect(isBodyUnread(body)).toBe(true)
  })
})
