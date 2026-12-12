import { describe, expect, it } from 'vitest'
import { importLink, sampleGraph } from './__test-utils__/fixtures'
import { hiveCells, hiveExtent, hiveProjects } from './hive'

/**
 * How many cells each column of a honeycomb holds.
 *
 * @param count - How many cells
 * @param widest - The most a column may hold
 * @returns The size of each column, from the tip
 */
function columnSizes(count: number, widest: number): number[] {
  const sizes: number[] = []
  for (const cell of hiveCells(count, widest)) {
    const column = Math.round(cell.along / (Math.sqrt(3) / 2))
    sizes[column] = (sizes[column] ?? 0) + 1
  }
  return sizes
}

describe('hiveCells', () => {
  it('widens by one cell a column from a single cell, then alternates under the widest', () => {
    expect(columnSizes(20, 4)).toEqual([1, 2, 3, 4, 3, 4, 3])
  })

  it('leaves what is left to the last column', () => {
    expect(columnSizes(8, 5)).toEqual([1, 2, 3, 2])
  })

  it('puts the earliest of each column nearest the middle line, the rest alternating outwards', () => {
    expect(hiveCells(6, 5).map((cell) => cell.across)).toEqual([0, -0.5, 0.5, 0, -1, 1])
  })

  it('keeps every two cells a pitch apart', () => {
    const cells = hiveCells(57, 5)
    const closest = Math.min(
      ...cells.flatMap((cell, index) =>
        cells.slice(index + 1).map((other) => Math.hypot(cell.along - other.along, cell.across - other.across))
      )
    )
    expect(closest).toBeCloseTo(1, 6)
  })

  it('holds no cell for no member', () => {
    expect(hiveCells(0, 5)).toEqual([])
  })
})

describe('hiveExtent', () => {
  it('reaches the farthest cell along and to either side', () => {
    expect(hiveExtent(hiveCells(6, 5))).toEqual({ along: Math.sqrt(3), least: -1, most: 1 })
  })

  it('reaches nowhere without a cell', () => {
    expect(hiveExtent([])).toEqual({ along: 0, least: 0, most: 0 })
  })
})

describe('hiveProjects', () => {
  it('orders the projects by how many depend on them, directly or through others, then by name', () => {
    expect(hiveProjects(sampleGraph(), []).map((project) => [project.name, project.dependents])).toEqual([
      ['lib-a', 3],
      ['lib-b', 2],
      ['app', 0],
      ['lib-c', 0],
      ['workspace', 0],
    ])
  })

  it('folds an end-to-end project into the library whose chain it runs in', () => {
    expect(hiveProjects(sampleGraph(), []).map((project) => project.name)).not.toContain('e2e-lib-a')
  })

  it('keeps what each project depends on directly, an entry counted as the project owning it', () => {
    expect(hiveProjects(sampleGraph(), []).find((project) => project.name === 'lib-c')?.dependencies).toEqual(['lib-a', 'lib-b'])
  })

  it('counts neither the files that test a project nor the tools it runs', () => {
    expect(hiveProjects(sampleGraph(), []).find((project) => project.name === 'lib-a')?.dependencies).toEqual([])
  })

  it('counts a cycle once', () => {
    const graph = sampleGraph()
    expect(hiveProjects({ ...graph, links: [...graph.links, importLink('lib-a', 'lib-c')] }, [])[0]).toEqual(
      expect.objectContaining({ name: 'lib-a', dependents: 3 })
    )
  })

  it('adds a project of the run the graph lacks', () => {
    expect(hiveProjects(sampleGraph(), ['lib-new']).map((project) => project.name)).toContain('lib-new')
  })

  it('lists the run in its own order without a graph', () => {
    expect(hiveProjects(null, ['lib-b', 'lib-a'])).toEqual([
      { name: 'lib-b', dependents: 0, dependencies: [] },
      { name: 'lib-a', dependents: 0, dependencies: [] },
    ])
  })
})
