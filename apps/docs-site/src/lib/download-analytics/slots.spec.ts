import { describe, expect, it } from 'vitest'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { assignSlots, SLOT_COUNT } from './slots'

describe('assignSlots', () => {
  it('gives slots in the order chosen', () => {
    expect([...assignSlots(['a', 'b'], createMap())]).toEqual([
      ['a', 0],
      ['b', 1],
    ])
  })

  it('keeps the slot of a package when another is taken out', () => {
    const held = assignSlots(['a', 'b', 'c'], createMap())
    expect(assignSlots(['a', 'c'], held).get('c')).toBe(2)
  })

  it('gives a new package the lowest slot nobody holds', () => {
    const held = assignSlots(['a', 'c'], assignSlots(['a', 'b', 'c'], createMap()))
    expect(assignSlots(['a', 'c', 'd'], held).get('d')).toBe(1)
  })

  it('gives no colour past the last slot', () => {
    const many = Array.from({ length: SLOT_COUNT + 2 }, (_, index) => `p${index}`)
    expect(assignSlots(many, createMap()).get(`p${SLOT_COUNT}`)).toBeNull()
  })

  it('gives a freed slot to a package that was waiting without one', () => {
    const many = Array.from({ length: SLOT_COUNT + 1 }, (_, index) => `p${index}`)
    const held = assignSlots(many, createMap())
    expect(assignSlots(many.slice(1), held).get(`p${SLOT_COUNT}`)).toBe(0)
  })
})
