import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The instant at which one entry of a store expires. */
export interface ExpiryNode {
  /** The instant, in milliseconds on the store's clock. */
  readonly at: number
  /** The tenant of the entry. */
  readonly tenant: string
  /** The key of the entry. */
  readonly key: string
}

/** Expiries kept so that the earliest is always at hand: adding one and taking the earliest out each cost by the logarithm of how many are held. */
export interface ExpiryHeap {
  /** Adds one expiry. */
  push(node: ExpiryNode): void
  /** The earliest expiry held, which stays held, or `undefined` when none is. Of two at one instant, either. */
  peek(): ExpiryNode | undefined
  /** Takes the earliest expiry out, or answers `undefined` when none is held. */
  pop(): ExpiryNode | undefined
  /** How many expiries are held. */
  size(): number
  /** Replaces everything held with the expiries given, at a cost by their number. */
  rebuild(nodes: readonly ExpiryNode[]): void
}

/**
 * Builds an empty heap of expiries: a binary heap in one array, ordered by instant and by nothing else.
 * It keeps the nodes it is given as they are and never looks at a tenant or a key, so whether a node still stands for an entry is its caller's to tell.
 *
 * @returns A heap that holds nothing, frozen.
 *
 * @example Taking expiries out in the order of their instants
 * ```typescript
 * const expiries = expiryHeap()
 * expiries.push({ at: 1700000060000, tenant: 'acme', key: 'code/41c2' })
 * expiries.push({ at: 1700000001000, tenant: 'acme', key: 'lease/backup' })
 * expiries.peek()?.key // 'lease/backup'
 * expiries.pop()?.key // 'lease/backup'
 * expiries.pop()?.key // 'code/41c2'
 * expiries.pop() // undefined
 * ```
 */
export function expiryHeap(): ExpiryHeap {
  let nodes: ExpiryNode[] = []
  // how: the children of the node at a place are at twice the place plus one and plus two, and no node is earlier than its parent
  const settle = (node: ExpiryNode, from: number): void => {
    let place = from
    for (let left = 2 * place + 1; left < nodes.length; left = 2 * place + 1) {
      const first = nodes[left] as ExpiryNode
      const second = nodes[left + 1]
      const earlier = second !== undefined && second.at < first.at ? second : first
      if (earlier.at >= node.at) {
        break
      }
      nodes[place] = earlier
      place = earlier === first ? left : left + 1
    }
    nodes[place] = node
  }
  return freeze({
    push: (node: ExpiryNode) => {
      let place = nodes.length
      nodes.push(node)
      while (place > 0) {
        const above = floor((place - 1) / 2)
        const parent = nodes[above] as ExpiryNode
        if (parent.at <= node.at) {
          break
        }
        nodes[place] = parent
        place = above
      }
      nodes[place] = node
    },
    peek: () => nodes[0],
    pop: () => {
      const earliest = nodes[0]
      const last = nodes.pop()
      if (last !== undefined && nodes.length > 0) {
        settle(last, 0)
      }
      return earliest
    },
    size: () => nodes.length,
    rebuild: (fresh: readonly ExpiryNode[]) => {
      nodes = [...fresh]
      for (let place = floor(nodes.length / 2) - 1; place >= 0; place -= 1) {
        settle(nodes[place] as ExpiryNode, place)
      }
    },
  })
}
