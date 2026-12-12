'use client'

import type { ExplorerDocument } from '@/lib/ci/model'
import { useEffect, useState } from 'react'
import { readGraph } from './graph'

/** The workspace graph as a view that only decorates with it reads it. */
export interface FollowedGraph {
  /** The graph, or null before it is read and when it could not be */
  document: ExplorerDocument | null
  /** Whether the read is over, with a graph or without one */
  settled: boolean
}

/** The read of the graph the visit shares: the graph changes with a main run, so one read serves every view that asks. */
let shared: Promise<ExplorerDocument | null> | null = null

/**
 * The workspace graph, read once a visit and shared. A read that fails, or a graph in a schema this page does not read, settles
 * without one, and the next view to ask reads again.
 * @returns The graph, and whether its read is over
 */
export function useGraph(): FollowedGraph {
  const [followed, setFollowed] = useState<FollowedGraph>({ document: null, settled: false })

  useEffect(() => {
    let abandoned = false
    shared ??= readGraph().then(
      (document) => (document?.schema === 1 ? document : null),
      () => null
    )
    void shared.then((document) => {
      // why: a visit that got no graph asks again the next time a view wants one
      if (document === null) shared = null
      if (!abandoned) setFollowed({ document, settled: true })
    })
    return () => {
      abandoned = true
    }
  }, [])

  return followed
}
