import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findUpwardWhere } from '@hyperfrontend/project-scope/core'
import { describe, expect, it } from '@hyperfrontend/testing'
import { renderTemplate } from '@hyperfrontend/workspace/generators'
import { libraryBadgeBlock } from '../../readme/badges'

/** The README the generator writes, as a template. */
const TEMPLATE = readFileSync(
  join(
    findUpwardWhere(process.cwd(), (directory) => existsSync(join(directory, 'hf.json'))) ?? '',
    'tools/package/src/generators/make-publishable/files/README.md.template'
  ),
  'utf8'
)

/**
 * The README the generator writes for a package.
 *
 * @param project - The project's name
 * @param packageName - The package's full name
 * @returns The rendered README
 */
function rendered(project: string, packageName: string): string {
  const libName = packageName.slice(packageName.indexOf('/') + 1)
  return renderTemplate(TEMPLATE, {
    packageName,
    packageNameEncoded: encodeURIComponent(packageName),
    libName,
    description: 'What it does.',
    badgeBlock: libraryBadgeBlock({ project, packageName }, true),
    licenseUrl: 'https://example.test/LICENSE.md',
    compatibilityGlyphs: { node: 'yes', browser: 'yes', webWorker: 'yes' },
    nodeFloorLabel: '18',
  })
}

describe('the README template', () => {
  it.each([
    ['a utility', 'lib-data-utils', '@hyperfrontend/data-utils'],
    ['a library that is no utility', 'lib-nexus', '@hyperfrontend/nexus'],
  ])("opens %s with the project's own badges and no badge of another service", (_case, project, packageName) => {
    const readme = rendered(project, packageName)
    expect({
      block: readme.includes(`# ${packageName}\n\n${libraryBadgeBlock({ project, packageName }, true)}\n\nWhat it does.`),
      elsewhere: ['codecov.io', 'img.shields.io', 'bundlephobia.com'].filter((host) => readme.includes(host)),
    }).toEqual({ block: true, elsewhere: [] })
  })
})
