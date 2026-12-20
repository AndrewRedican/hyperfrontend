'use client'

import type { ContentNode } from '@/lib/size/contents'
import type { Compression } from '@/lib/size/metrics'
import type { CSSProperties } from 'react'
import { SegmentedControl } from '@/components/segmented-control'
import { CATEGORY_LABELS, pathTo } from '@/lib/size/contents'
import { formatShare, formatSize } from '@/lib/size/format'
import { BUNDLED_LABELS, COMPRESSIONS, PUBLISHED_LABELS, sizeOf } from '@/lib/size/metrics'
import { Fragment, useEffect, useState } from 'react'
import { Chevron, Swatch } from './size-parts'
import { SizeTreemap } from './size-treemap'

/** The two ways the contents are drawn. */
type View = 'map' | 'table'

/** The choices of the view control. */
const VIEWS = [
  { value: 'map', label: 'Map' },
  { value: 'table', label: 'Table' },
] as const

/** Props for {@link SizeContents}. */
export interface SizeContentsProps {
  /** The tarball's contents as a hierarchy */
  root: ContentNode
  /** How figures are compressed */
  compression: Compression
}

/** Props for {@link FileFacts}. */
interface FileFactsProps {
  /** The selected file's node */
  node: ContentNode
  /** Called to clear the selection */
  onClose: () => void
}

/**
 * Everything the report holds about one file.
 * @param props - See {@link FileFactsProps}.
 * @param props.node - The selected file's node
 * @param props.onClose - Called to clear the selection
 * @returns The facts, or nothing for a node that is no file.
 */
function FileFacts({ node, onClose }: FileFactsProps) {
  const file = node.file
  if (file === null || node.category === null) return null
  return (
    <div className="size-file" role="status">
      <div className="size-file__head">
        <Swatch category={node.category} />
        <code>{file.path}</code>
        <button type="button" className="size-icon-button" onClick={onClose} aria-label="Clear the selected file">
          <svg className="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.75} aria-hidden="true">
            <path strokeLinecap="round" d="m4 4 8 8M12 4l-8 8" />
          </svg>
        </button>
      </div>
      <dl className="size-figures">
        <div>
          <dt>kind</dt>
          <dd>{`${CATEGORY_LABELS[node.category]}${file.format === null ? '' : `, ${file.format}`}`}</dd>
        </div>
        {COMPRESSIONS.map((each, index) => (
          <div key={each}>
            <dt>{PUBLISHED_LABELS[each]}</dt>
            <dd>{formatSize(node.sizes[index] as number)}</dd>
          </div>
        ))}
        {file.loaded === null ? null : (
          <div>
            <dt>{BUNDLED_LABELS.none}</dt>
            <dd>{formatSize(file.loaded.min)}</dd>
          </div>
        )}
      </dl>
    </div>
  )
}

/**
 * What a tarball holds, explored from its kinds of bytes down to single files.
 *
 * The same hierarchy is drawn two ways, a map for shape and a table for exact
 * rows, and both step through it together: the legend's kinds, the path above
 * the drawing and the drawing itself all bring a node into view, so there is
 * one place the reader is and three ways to move it.
 * @param props - See {@link SizeContentsProps}.
 * @param props.root - The tarball's contents as a hierarchy
 * @param props.compression - How figures are compressed
 * @returns The explorer of the contents.
 */
export function SizeContents({ root, compression }: SizeContentsProps) {
  const [view, setView] = useState<View>('map')
  const [focusId, setFocusId] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const metric = COMPRESSIONS.indexOf(compression) as 0 | 1 | 2
  const trail = pathTo(root, focusId)
  const focus = trail[trail.length - 1] ?? root
  const whole = sizeOf(root.sizes, compression)
  const selected = selectedId === null ? undefined : pathTo(root, selectedId).pop()

  useEffect(() => {
    // why: another version's tarball is another hierarchy, and a place in the old one may not exist in it
    setFocusId('')
    setSelectedId(null)
  }, [root])

  const pick = (node: ContentNode): void => {
    if (node.file === null) {
      setFocusId(node.id)
      setSelectedId(null)
    } else setSelectedId(node.id === selectedId ? null : node.id)
  }
  const show = (id: string): void => {
    setFocusId(id)
    setSelectedId(null)
  }

  return (
    <div className="size-contents">
      <ul className="size-legend">
        {root.children.map((node) =>
          node.category === null ? null : (
            <li key={node.id}>
              <button
                type="button"
                className="size-legend__item"
                data-category={node.category}
                aria-pressed={trail[0]?.id === node.id}
                onClick={() => show(focusId === node.id ? '' : node.id)}
              >
                <Swatch category={node.category} />
                <span className="size-legend__label">{node.label}</span>
                <span className="size-legend__figure">{formatSize(sizeOf(node.sizes, compression))}</span>
                <span className="size-legend__share">{formatShare(sizeOf(node.sizes, compression), whole)}</span>
              </button>
            </li>
          )
        )}
      </ul>

      <div className="size-contents__bar">
        <nav className="size-path" aria-label="Place in the package">
          <button type="button" className="size-path__step" disabled={trail.length === 0} onClick={() => show('')}>
            {/* why: the scope is in the page's title; here the name alone leaves the path its room */}
            {root.label.slice(root.label.indexOf('/') + 1)}
          </button>
          {trail.map((node, index) => (
            <Fragment key={node.id}>
              <Chevron />
              <button type="button" className="size-path__step" disabled={index === trail.length - 1} onClick={() => show(node.id)}>
                {node.label}
              </button>
            </Fragment>
          ))}
        </nav>
        <SegmentedControl label="View" options={VIEWS} value={view} onChange={setView} />
      </div>

      {view === 'map' ? (
        <>
          <SizeTreemap
            focus={focus}
            metric={metric}
            whole={whole}
            selected={selectedId}
            onPick={pick}
            onBack={() => show(trail[trail.length - 2]?.id ?? '')}
          />
          {selected === undefined ? null : <FileFacts node={selected} onClose={() => setSelectedId(null)} />}
        </>
      ) : (
        <table className="size-rows">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Files</th>
              <th scope="col">{PUBLISHED_LABELS[compression]}</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            {focus.children.map((node) => {
              const size = sizeOf(node.sizes, compression)
              return (
                <tr key={node.id}>
                  <th scope="row">
                    {node.file === null ? (
                      <button type="button" className="size-rows__open" onClick={() => show(node.id)}>
                        {node.category === null ? null : <Swatch category={node.category} />}
                        <code>{`${node.label}/`}</code>
                        <Chevron />
                      </button>
                    ) : (
                      <span className="size-rows__file">
                        {node.category === null ? null : <Swatch category={node.category} />}
                        <code>{node.label}</code>
                      </span>
                    )}
                  </th>
                  <td>{node.file === null ? node.files : ''}</td>
                  <td>{formatSize(size)}</td>
                  <td>
                    <span className="size-rows__share">
                      <span className="size-meter" aria-hidden="true">
                        <span data-category={node.category} style={{ '--size-value': whole === 0 ? 0 : size / whole } as CSSProperties} />
                      </span>
                      {formatShare(size, whole)}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
