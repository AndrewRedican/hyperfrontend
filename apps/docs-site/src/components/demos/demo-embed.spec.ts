import type { DemoManifestEntry } from '../../lib/demo-manifest'
import type { DemoShell, DemoShellMountOptions, DemoWiring } from './demo-wiring'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoEmbed } from './demo-embed'

/** What the fake wiring saw of every shell the embed created. */
const sessions: { url: string; calls: string[] }[] = []

/** Every lifecycle call across all sessions, in the order they happened, each tagged with its session's number. */
const timeline: string[] = []

/**
 * A shell that records which of its lifecycle members the embed called.
 *
 * @param options - What the embed mounted the shell with
 * @returns A shell whose lifecycle calls land in the session log and the timeline
 */
function recordingShell(options: DemoShellMountOptions): DemoShell {
  const session = { url: options.url, calls: [] as string[] }
  sessions.push(session)
  const number = sessions.length
  const record = (call: string) => {
    session.calls.push(call)
    timeline.push(`${call} ${number}`)
  }
  return {
    open: () => record('open'),
    close: () => record('close'),
    destroy: () => record('destroy'),
    send: () => undefined,
    request: () => Promise.resolve(undefined),
    on: () => () => undefined,
    isOpen: false,
  }
}

const wiring: DemoWiring = { createShell: recordingShell, contractLabel: 'test', proofEvents: [], silenceTimeoutMs: 60_000 }

vi.mock('./demo-wiring', () => ({ demoWiringFor: () => wiring }))

const entry: DemoManifestEntry = {
  slug: 'clock',
  title: 'Clock',
  summary: '',
  description: '',
  boundary: 'cross-site',
  featureUrl: 'https://clock.example/',
  stack: '',
  frameworks: [],
  shows: ['contracts'],
}

let container: HTMLElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  sessions.length = 0
  timeline.length = 0
  container = document.createElement('div')
  document.body.append(container)
})

afterEach(() => {
  container.remove()
})

describe('a mounted demo embed', () => {
  it('opens one session against the demo and destroys it when the page lets go of it', () => {
    const root = createRoot(container)
    act(() => root.render(createElement(DemoEmbed, { entry })))
    act(() => root.unmount())
    expect(sessions).toEqual([{ url: 'https://clock.example/', calls: ['open', 'destroy'] }])
  })

  it('trades its session for a fresh one when it is keyed anew, never holding two at once', () => {
    const root = createRoot(container)
    act(() => root.render(createElement(DemoEmbed, { key: 0, entry })))
    act(() => root.render(createElement(DemoEmbed, { key: 1, entry })))
    act(() => root.unmount())
    expect(timeline).toEqual(['open 1', 'destroy 1', 'open 2', 'destroy 2'])
  })
})
