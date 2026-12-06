import type { ExpiryHeap, ExpiryNode } from './expiry-heap'
import { describe, expect, it } from '@hyperfrontend/testing'
import { expiryHeap } from './expiry-heap'

/** Nodes whose instants count how often they are read: each comparison a heap makes reads two. */
interface CountedNodes {
  /** Builds a node at an instant. */
  readonly node: (at: number) => ExpiryNode
  /** Runs something and answers how many readings of an instant it made. */
  readonly readsOf: (run: () => unknown) => number
}

/**
 * Builds a node of the tenant `acme` whose key says its instant.
 *
 * @param at - The instant.
 * @returns A node that expires then.
 */
const nodeAt = (at: number): ExpiryNode => ({ at, tenant: 'acme', key: `key-${at}` })

/**
 * Lists a number of instants in an order that is neither rising nor falling.
 *
 * @param count - How many instants; up to 1009 of them are distinct.
 * @returns The instants.
 */
const scattered = (count: number): number[] => Array.from({ length: count }, (_unused, index) => (index * 7919) % 1009)

/**
 * Takes every node out of a heap.
 *
 * @param heap - The heap to empty.
 * @returns The instants in the order they came out.
 */
const drained = (heap: ExpiryHeap): number[] => {
  const instants: number[] = []
  for (let node = heap.pop(); node !== undefined; node = heap.pop()) {
    instants.push(node.at)
  }
  return instants
}

/**
 * Builds nodes that count the readings of their instants.
 *
 * @returns The builder of a node and the counter of readings.
 */
const countedNodes = (): CountedNodes => {
  let reads = 0
  return {
    node: (at) => ({
      get at(): number {
        reads += 1
        return at
      },
      tenant: 'acme',
      key: 'counted',
    }),
    readsOf: (run) => {
      const before = reads
      run()
      return reads - before
    },
  }
}

describe('expiryHeap', () => {
  it('holds nothing at first', () => {
    const heap = expiryHeap()
    expect({ size: heap.size(), peek: heap.peek(), pop: heap.pop() }).toEqual({ size: 0, peek: undefined, pop: undefined })
  })

  it('gives its nodes back in the order of their instants, whatever order they were added in', () => {
    const heap = expiryHeap()
    scattered(500).forEach((at) => heap.push(nodeAt(at)))
    expect(drained(heap)).toEqual(scattered(500).sort((left, right) => left - right))
  })

  it('gives back nodes added in rising order and in falling order alike', () => {
    const [rising, falling] = [expiryHeap(), expiryHeap()]
    for (let at = 0; at < 100; at += 1) {
      rising.push(nodeAt(at))
      falling.push(nodeAt(99 - at))
    }
    expect([drained(rising), drained(falling)]).toEqual([
      Array.from({ length: 100 }, (_unused, at) => at),
      Array.from({ length: 100 }, (_unused, at) => at),
    ])
  })

  it('keeps every node of one instant', () => {
    const heap = expiryHeap()
    ;[5, 3, 5, 3, 5].forEach((at) => heap.push(nodeAt(at)))
    expect(drained(heap)).toEqual([3, 3, 5, 5, 5])
  })

  it('answers the earliest node on a peek and keeps it', () => {
    const heap = expiryHeap()
    ;[30, 10, 20].forEach((at) => heap.push(nodeAt(at)))
    expect({ peeked: [heap.peek()?.at, heap.peek()?.at], size: heap.size() }).toEqual({ peeked: [10, 10], size: 3 })
  })

  it('gives back the very node it was given', () => {
    const heap = expiryHeap()
    const node = nodeAt(10)
    heap.push(node)
    expect(heap.pop()).toBe(node)
  })

  it('is empty once its only node is taken out', () => {
    const heap = expiryHeap()
    heap.push(nodeAt(10))
    heap.pop()
    expect({ size: heap.size(), peek: heap.peek() }).toEqual({ size: 0, peek: undefined })
  })

  it('counts a node in on a push and out on a pop', () => {
    const heap = expiryHeap()
    ;[3, 1, 2].forEach((at) => heap.push(nodeAt(at)))
    heap.pop()
    expect(heap.size()).toBe(2)
  })

  it('takes nodes added after a pop in their order too', () => {
    const heap = expiryHeap()
    ;[40, 20].forEach((at) => heap.push(nodeAt(at)))
    const first = heap.pop()?.at
    ;[10, 30].forEach((at) => heap.push(nodeAt(at)))
    expect([first, ...drained(heap)]).toEqual([20, 10, 30, 40])
  })

  it('holds after a rebuild the nodes it was given and none it held before, in the order of their instants', () => {
    const heap = expiryHeap()
    ;[1, 2, 3].forEach((at) => heap.push(nodeAt(at)))
    heap.rebuild(scattered(300).map(nodeAt))
    expect({ size: heap.size(), drained: drained(heap) }).toEqual({
      size: 300,
      drained: scattered(300).sort((left, right) => left - right),
    })
  })

  it('holds nothing after a rebuild from no nodes', () => {
    const heap = expiryHeap()
    heap.push(nodeAt(1))
    heap.rebuild([])
    expect({ size: heap.size(), pop: heap.pop() }).toEqual({ size: 0, pop: undefined })
  })

  it('keeps a list of its own after a rebuild, whatever becomes of the one it was given', () => {
    const heap = expiryHeap()
    const given = [nodeAt(2), nodeAt(1)]
    heap.rebuild(given)
    given.length = 0
    expect(drained(heap)).toEqual([1, 2])
  })

  it('reads at most 40 instants to take the earliest of 1024 nodes out', () => {
    const { node, readsOf } = countedNodes()
    const heap = expiryHeap()
    scattered(1024).forEach((at) => heap.push(node(at)))
    expect(Math.max(...Array.from({ length: 200 }, () => readsOf(() => heap.pop())))).toBeLessThanOrEqual(40)
  })

  it('reads at most 20 instants to add a node to 1023 others, the earliest of all included', () => {
    const { node, readsOf } = countedNodes()
    const heap = expiryHeap()
    scattered(1023).forEach((at) => heap.push(node(at + 1)))
    expect(readsOf(() => heap.push(node(0)))).toBeLessThanOrEqual(20)
  })

  it('reads no instant to answer the earliest node or the size', () => {
    const { node, readsOf } = countedNodes()
    const heap = expiryHeap()
    scattered(100).forEach((at) => heap.push(node(at)))
    expect(readsOf(() => [heap.peek(), heap.size()])).toBe(0)
  })

  it('reads at most four instants per node to rebuild from 1000 nodes', () => {
    const { node, readsOf } = countedNodes()
    const fresh = scattered(1000).map(node)
    expect(readsOf(() => expiryHeap().rebuild(fresh))).toBeLessThanOrEqual(4000)
  })

  it('is frozen', () => {
    expect(Object.isFrozen(expiryHeap())).toBe(true)
  })
})
