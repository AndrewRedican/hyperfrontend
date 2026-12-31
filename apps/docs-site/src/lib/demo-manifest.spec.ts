import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { entries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { DEMO_MANIFEST, demoHref, liveDemos } from './demo-manifest'
import { DEMO_ORIGINS } from './demo-origins'
import { demoPreviewFor } from './demo-preview'

/** The workspace root, from this file's place in the docs site. */
const WORKSPACE_ROOT = resolve(__dirname, '../../../..')

/** What `.env.development` sets, line by line. */
const DEVELOPMENT_ENV = readFileSync(resolve(__dirname, '../../.env.development'), 'utf-8').split('\n')

/**
 * The origin a demo project deploys to, as its project.json declares it.
 *
 * @param project - Workspace-relative path of the project.json
 * @returns The declared origin, or undefined when the project declares none
 */
function deployedOrigin(project: string): string | undefined {
  const config = parse(readFileSync(resolve(WORKSPACE_ROOT, project), 'utf-8')) as { metadata?: { deploy?: { origin?: string } } }
  return config.metadata?.deploy?.origin
}

const origins = entries(DEMO_ORIGINS).map(([slug, origin]) => ({ slug, ...origin }))

describe('the demo manifest', () => {
  it('gives every demo its own slug', () => {
    expect(DEMO_MANIFEST.map((entry) => entry.slug).filter((slug, index, all) => all.indexOf(slug) !== index)).toEqual([])
  })

  it('names exactly one featured demo, and it is live', () => {
    expect(DEMO_MANIFEST.filter((entry) => entry.featured === true).map((entry) => entry.featureUrl !== undefined)).toEqual([true])
  })

  it('has a still for every live demo, so no live card falls back to a glyph', () => {
    expect(liveDemos().filter((entry) => demoPreviewFor(entry.slug) === undefined)).toEqual([])
  })

  it('names the frameworks of every live demo, so a search by framework finds it', () => {
    expect(liveDemos().filter((entry) => entry.frameworks.length === 0)).toEqual([])
  })

  it('says what every demo shows', () => {
    expect(DEMO_MANIFEST.filter((entry) => entry.shows.length === 0)).toEqual([])
  })

  it('links only source the repository has', () => {
    expect(
      DEMO_MANIFEST.flatMap((entry) => entry.sourceLinks ?? []).filter(({ href }) => {
        // how: the repository's host writes a file or directory on main as …/main/<path>, whichever host the site links
        const path = href.split('/main/')[1]
        return path === undefined || !existsSync(resolve(WORKSPACE_ROOT, path))
      })
    ).toEqual([])
  })

  it('lists the live demos before the planned ones', () => {
    expect(DEMO_MANIFEST.slice(0, liveDemos().length)).toEqual(liveDemos())
  })

  it('gives each live demo a page and each planned demo a catalogue card', () => {
    expect(DEMO_MANIFEST.map(demoHref)).toEqual([
      '/demos/clock/',
      '/demos/heartbeat/',
      '/demos/koi-pond/',
      '/demos/#chess',
      '/demos/#events',
      '/demos/#file-share',
      '/demos/#views',
    ])
  })
})

/** The demo a guide says it is built on, read from the guide's own metadata. */
interface GuideDemo {
  /** The guide's directory under `content/guides`. */
  guide: string
  /** The manifest slug its `meta.json` names, when it names one. */
  demo?: string
}

/** Where every guide's source lives, read here rather than through the generated index. */
const GUIDES_DIR = resolve(__dirname, '../../content/guides')

const guideDemos: GuideDemo[] = readdirSync(GUIDES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => ({
    guide: entry.name,
    demo: (parse(readFileSync(resolve(GUIDES_DIR, entry.name, 'meta.json'), 'utf-8')) as GuideDemo).demo,
  }))
  .filter(({ demo }) => demo !== undefined)

describe('the guides built on a demo', () => {
  it('each name a live demo, so the guide links its page', () => {
    expect(guideDemos.filter(({ demo }) => !liveDemos().some((entry) => entry.slug === demo))).toEqual([])
  })
})

describe('the demo origins', () => {
  it('cover exactly the live demos', () => {
    expect(keys(DEMO_ORIGINS).sort()).toEqual(
      liveDemos()
        .map((entry) => entry.slug)
        .sort()
    )
  })

  it.each(origins)('deploy $slug where its project says it deploys', ({ deployed, project }) => {
    expect(createURL(deployed).origin).toBe(deployedOrigin(project))
  })

  it.each(origins)('point the development build at the local port of $slug', ({ variable, localPort }) => {
    expect(DEVELOPMENT_ENV).toContain(`${variable}=http://localhost:${localPort}/`)
  })

  it('give every demo a port of its own', () => {
    expect(origins.map(({ localPort }) => localPort).filter((port, index, all) => all.indexOf(port) !== index)).toEqual([])
  })
})
