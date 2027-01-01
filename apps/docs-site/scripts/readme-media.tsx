#!/usr/bin/env node
/**
 * Draws the root README's cards from the site's own sources and lays them out in the README.
 *
 * The cards, their words and their links are declared in `src/lib/readme-cards.ts`;
 * this script draws each with the landing's own components, once for each of
 * GitHub's themes, screenshots it in Chromium with a transparent ground and
 * writes it as WebP under `assets/media/readme`, removing any file there that
 * no card draws, then rewrites each README block between its markers.
 *
 * Usage: `npm run readme-media` from `apps/docs-site`; set `CHROMIUM` to use a
 * browser other than Playwright's own. `--readme` rewrites the README blocks
 * without drawing the cards.
 */
import type { ReactNode } from 'react'
import type { Motion } from '../src/lib/brand-cube/motion'
import type { ProductId } from '../src/lib/products'
import type { ReadmeTheme } from '../src/lib/readme-cards'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { logger } from '@hyperfrontend/logging'
import { CubeGlyph } from '../src/components/brand-cube/cube-glyph'
import { CubeDrawing } from '../src/components/landing/cube-drawing'
import { packageAccentHue } from '../src/components/package/package-accents'
import { STATIONS } from '../src/components/products/workspace/workspace-content'
import { drafting } from '../src/lib/brand-cube/drafting'
import { REST_FRAME } from '../src/lib/brand-cube/intro'
import { MOTION_AT_REST, plateLift } from '../src/lib/brand-cube/motion'
import { cubePaletteCss } from '../src/lib/brand-cube/palette'
import { buildScene, faceAnchor } from '../src/lib/brand-cube/scene'
import { PRODUCT_PITCHES } from '../src/lib/product-pitch'
import { getProduct, PRODUCTS, UMBRELLA } from '../src/lib/products'
import {
  address,
  BLOCK_WIDTH,
  cardFile,
  HERO_HEIGHT,
  heroLine,
  PITCH_WIDTH,
  PRODUCT_DESCRIPTORS,
  PRODUCT_ROW_HEIGHT,
  productProof,
  README_MEDIA_DIR,
  README_THEMES,
  writeBlocks,
} from '../src/lib/readme-cards'
import { SITE_URL } from '../src/lib/site'

const ROOT = resolve(__dirname, '../../..')
const OUT = join(ROOT, README_MEDIA_DIR)
const README = join(ROOT, 'README.md')
/** The families every card sets its words in; a card drawn in a fallback face is refused. */
const FONTS = ['Lexend', 'Inter', 'JetBrains Mono']

/**
 * Page script naming each of {@link FONTS} the page cannot draw: a face that is not
 * installed falls back, so its text measures the same as the fallback on both grounds.
 * why: given as source, because the transpiler wraps named functions in a helper the page lacks.
 */
const FONT_PROBE = `document.fonts.ready.then(() => {
  const context = document.createElement('canvas').getContext('2d')
  const width = (font) => { context.font = '40px ' + font; return context.measureText('Build on your own terms 0123456789').width }
  return ${stringify(FONTS)}.filter((family) => ['serif', 'monospace'].every((ground) => width('"' + family + '", ' + ground) === width(ground)))
})`

const hues = fromEntries(PRODUCTS.map((p) => [p.id, packageAccentHue(p.packageName)])) as Record<ProductId, number>
const [lightPalette, darkPalette] = cubePaletteCss('.cube', hues)
  .replace(/^\.cube\{/, '')
  .replace(/\}$/, '')
  .split('}.dark .cube{')

const dataUri = (path: string, type: string) => `data:${type};base64,${readFileSync(path).toString('base64')}`
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`

/** A model chip's colours. */
interface ChipTone {
  /** Its rim */
  rim: string
  /** Its words */
  text: string
}

/** One theme's colours: the card's grounds and inks, and how a solution's hue is drawn on them. */
interface Tone {
  /** Which theme */
  theme: ReadmeTheme
  /** Headlines */
  ink: string
  /** Body text */
  text: string
  /** Secondary words: eyebrows, the struck pain */
  muted: string
  /** Quietest marks: comments, the model's arrows */
  faint: string
  /** The card's outer rim */
  rim: string
  /** The dotted seam between the two cards of a unit */
  seam: string
  /** The card's ground */
  ground: string
  /** A full-bleed band drawn on the card: the terminal */
  band: string
  /** The card's inner top highlight */
  sheen: string
  /** A model chip's rim and words */
  chip: ChipTone
  /** The address the hero opens */
  link: string
  /** The wordmark's gradient */
  wordmark: string
  /** The mark beside the wordmark */
  logo: string
  /** The cube's custom properties and the drafting strokes' colours */
  cube: string
  /** A solution's hue as words: its name and its descriptor */
  accent: (hue: number) => string
  /** A solution's hue as a line: the strike through its pain */
  stroke: (hue: number) => string
  /** A solution's hue as a soft light in a corner, at a strength of 0 to 1 */
  glow: (hue: number, strength: number) => string
  /** The Forge poster drawn for this theme */
  forgePoster: string
}

/** Each theme's {@link Tone}. */
const TONES: Record<ReadmeTheme, Tone> = {
  dark: {
    theme: 'dark',
    ink: '#f8fafc',
    text: '#cbd5e1',
    muted: '#8494ab',
    faint: '#64748b',
    rim: 'rgba(148,163,184,.26)',
    seam: 'rgba(148,163,184,.42)',
    ground: 'linear-gradient(180deg,#111a2e 0%,#0b1222 100%)',
    band: '#0a0f1c',
    sheen: 'inset 0 1px 0 rgba(255,255,255,.06)',
    chip: { rim: 'rgba(148,163,184,.3)', text: '#cbd5e1' },
    link: '#93c5fd',
    wordmark: 'linear-gradient(90deg,#a78bfa,#60a5fa)',
    logo: 'assets/logo/hf-dark.svg',
    cube: `.cube{${darkPalette};--cube-gap:#0e1628}.stroke-slate-400{stroke:#475569}.stroke-slate-900{stroke:#e2e8f0}.fill-slate-500{fill:#94a3b8}.fill-slate-200{fill:#334155}`,
    accent: (h) => hsl(h, 70, 66),
    stroke: (h) => hsl(h, 70, 55),
    glow: (h, a) => hsl(h, 80, 50, 0.2 * a),
    forgePoster: 'assets/media/forge-mirror/poster.dark.webp',
  },
  light: {
    theme: 'light',
    ink: '#0f172a',
    text: '#334155',
    muted: '#64748b',
    faint: '#94a3b8',
    rim: 'rgba(15,23,42,.13)',
    seam: 'rgba(100,116,139,.45)',
    ground: 'linear-gradient(180deg,#ffffff 0%,#f8fafc 100%)',
    band: '#f1f5f9',
    sheen: 'inset 0 1px 0 rgba(255,255,255,.9)',
    chip: { rim: 'rgba(15,23,42,.16)', text: '#334155' },
    link: '#2563eb',
    wordmark: 'linear-gradient(90deg,#7c3aed,#2563eb)',
    logo: 'assets/logo/hf-light.svg',
    cube: `.cube{${lightPalette};--cube-gap:#ffffff}.stroke-slate-400{stroke:#94a3b8}.stroke-slate-900{stroke:#0f172a}.fill-slate-500{fill:#64748b}.fill-slate-200{fill:#e2e8f0}`,
    accent: (h) => hsl(h, 65, 36),
    stroke: (h) => hsl(h, 70, 45),
    glow: (h, a) => hsl(h, 80, 55, 0.11 * a),
    forgePoster: 'assets/media/forge-mirror/poster.light.webp',
  },
}

/** Where a cell sits in its block: each side is the block's edge or shared with a neighbour. */
interface Seat {
  top: boolean
  right: boolean
  bottom: boolean
  left: boolean
}

const RADIUS = 18

/**
 * A cell's borders and corners: a rim and a rounded corner on the block's
 * outer edges, one dotted seam where it meets a neighbour to its right or
 * below, and nothing on the sides its left and upper neighbours already draw.
 * @param edge - Which of the cell's sides are the block's outer edges
 * @param tone - The theme's colours
 * @returns The cell's border and corner styles
 */
function seatStyle(edge: Seat, tone: Tone) {
  const rim = `1px solid ${tone.rim}`
  const seam = `1.5px dotted ${tone.seam}`
  const corner = (a: boolean, b: boolean) => (a && b ? RADIUS : 0)
  return {
    borderTop: edge.top ? rim : 'none',
    borderLeft: edge.left ? rim : 'none',
    borderRight: edge.right ? rim : seam,
    borderBottom: edge.bottom ? rim : seam,
    borderRadius: `${corner(edge.top, edge.left)}px ${corner(edge.top, edge.right)}px ${corner(edge.bottom, edge.right)}px ${corner(edge.bottom, edge.left)}px`,
  }
}

/**
 * The stylesheet of every card in one theme.
 * @param tone - The theme's colours
 * @returns The stylesheet
 */
function stylesheet(tone: Tone): string {
  return `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:transparent}
body{font-family:Inter,system-ui,sans-serif;color:${tone.text};-webkit-font-smoothing:antialiased}
${tone.cube}
.card{position:relative;overflow:hidden;border-radius:${RADIUS}px;border:1px solid ${tone.rim};background:${tone.ground};box-shadow:${tone.sheen}}
.glow{position:absolute;inset:0;pointer-events:none}
.mono{font-family:'JetBrains Mono',monospace}
.display{font-family:Lexend,system-ui,sans-serif}
.eyebrow{font-family:'JetBrains Mono',monospace;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:${tone.muted};display:flex;align-items:center;gap:9px}
.dot{width:7px;height:7px;border-radius:50%;display:inline-block}
.chip{font-family:'JetBrains Mono',monospace;font-size:12.5px;padding:6px 11px;border-radius:999px;border:1px solid ${tone.chip.rim};color:${tone.chip.text};white-space:nowrap}
.flow{color:${tone.faint};font-size:14px}
`
}

/**
 * A page holding one card, sized to it.
 * @param width - The card's width in CSS pixels
 * @param tone - The theme's colours
 * @param body - The card
 * @returns The page's HTML
 */
function page(width: number, tone: Tone, body: ReactNode): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${stylesheet(tone)}</style></head><body><div id="shot" style="width:${width}px">${renderToStaticMarkup(<>{body}</>)}</div></body></html>`
}

/** Where the hero draws its cube: the centre and the scale. */
interface CubeView {
  /** Horizontal centre in CSS pixels */
  cx: number
  /** Vertical centre in CSS pixels */
  cy: number
  /** Scale of the landing's cube */
  s: number
}

/**
 * The hero's cube, drawn by the landing's own component, with each product face's anchor.
 * @param view - Where the cube is drawn
 * @returns The cube's drawing and the point on each product's face a callout leads from
 */
function heroCube(view: CubeView) {
  const motion: Motion = {
    ...MOTION_AT_REST,
    tint: { workspace: 1, forge: 1, features: 1 },
    lift: { workspace: 18, forge: 18, features: 18 },
  }
  const state = { rotation: motion.rotation, explode: REST_FRAME.explode, lift: plateLift(motion) }
  const scene = buildScene(state, view)
  const draft = drafting(REST_FRAME, state.rotation, view)
  const anchors = fromEntries(PRODUCTS.map((p) => [p.id, faceAnchor(p.id, state, view)])) as Record<ProductId, readonly [number, number]>
  return {
    anchors,
    svg: (
      <CubeDrawing
        idPrefix="readme-hero"
        frame={REST_FRAME}
        motion={motion}
        scene={scene}
        drafting={draft}
        leaders={[]}
        focus={null}
        view={view}
      />
    ),
  }
}

/** Props of {@link Glyph}. */
interface GlyphProps {
  /** The product whose face is lit */
  product: ProductId
  /** Width and height in CSS pixels */
  size: number
  /** Prefix of the glyph's gradient id, distinct on each card */
  id: string
}

/**
 * The landing's glyph: the cube with one product's face lit.
 * @param props - See {@link GlyphProps}
 * @param props.product - The product whose face is lit
 * @param props.size - Width and height in CSS pixels
 * @param props.id - Prefix of the glyph's gradient id
 * @returns The glyph
 */
function Glyph({ product, size, id }: GlyphProps) {
  return (
    <span className="cube" style={{ display: 'inline-flex', width: size, height: size }}>
      <CubeGlyph product={product} idPrefix={id} />
    </span>
  )
}

/** Where a hero callout's label sits, in CSS pixels. */
interface Point {
  /** From the card's left edge */
  x: number
  /** From the card's top edge */
  y: number
}

/** Props of a card drawn in one theme. */
interface ToneProps {
  /** The theme's colours */
  tone: Tone
}

/**
 * The opening card: name, proposition, the cube with each product on its face.
 * @param props - See {@link ToneProps}
 * @param props.tone - The theme's colours
 * @returns The hero card
 */
function Hero({ tone }: ToneProps) {
  const W = BLOCK_WIDTH
  const H = HERO_HEIGHT
  const view = { cx: 618, cy: 200, s: 0.47 }
  const { anchors, svg } = heroCube(view)
  const callout: Record<ProductId, Point> = {
    workspace: { x: 686, y: 34 },
    forge: { x: 432, y: 306 },
    features: { x: 686, y: 306 },
  }
  const light = tone.theme === 'light'
  return (
    <div className="card" style={{ width: W, height: H }}>
      <div
        className="glow"
        style={{
          background: light
            ? `radial-gradient(360px 260px at 620px 200px, rgba(59,130,246,.10), transparent 70%), radial-gradient(420px 300px at 0 0, rgba(99,102,241,.08), transparent 70%)`
            : `radial-gradient(360px 260px at 620px 200px, rgba(59,130,246,.22), transparent 70%), radial-gradient(420px 300px at 0 0, rgba(99,102,241,.14), transparent 70%)`,
        }}
      />
      <svg className="cube" width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0 }}>
        {svg}
        {PRODUCTS.map((p) => {
          const [ax, ay] = anchors[p.id]
          const c = callout[p.id]
          const ty = c.y + 12
          const ex = p.id === 'forge' ? c.x + 118 : c.x - 10
          return (
            <g key={p.id} stroke={tone.stroke(hues[p.id])} strokeOpacity={0.8} fill="none" strokeWidth={1}>
              <polyline points={`${ax},${ay} ${p.id === 'forge' ? ax - 30 : ax + (ex - ax) * 0.2},${ty} ${ex},${ty}`} />
              <circle cx={ax} cy={ay} r={3} fill={tone.stroke(hues[p.id])} stroke="none" />
            </g>
          )
        })}
      </svg>
      {PRODUCTS.map((p) => {
        const c = callout[p.id]
        return (
          <div
            key={p.id}
            style={{
              position: 'absolute',
              left: p.id === 'forge' ? c.x - 10 : c.x,
              top: c.y,
              display: 'flex',
              gap: 8,
              alignItems: 'center',
            }}
          >
            <Glyph product={p.id} size={22} id={`hero-${p.id}`} />
            <div>
              <div className="display" style={{ fontWeight: 600, fontSize: 15, color: tone.ink }}>
                {p.name}
              </div>
              <div className="mono" style={{ fontSize: 9.5, letterSpacing: '.08em', whiteSpace: 'nowrap', color: tone.accent(hues[p.id]) }}>
                {PRODUCT_DESCRIPTORS[p.id].toUpperCase()}
              </div>
            </div>
          </div>
        )
      })}
      <div style={{ position: 'absolute', left: 40, top: 34, bottom: 34, width: 440, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src={dataUri(join(ROOT, tone.logo), 'image/svg+xml')} width={30} height={30} alt="" />
          <span
            className="display"
            style={{ fontWeight: 600, fontSize: 19, background: tone.wordmark, WebkitBackgroundClip: 'text', color: 'transparent' }}
          >
            {UMBRELLA.name}
          </span>
        </div>
        <div className="eyebrow" style={{ marginTop: 'auto', fontSize: 11 }}>
          <span className="dot" style={{ background: '#3b82f6' }} />
          Open source · MIT · TypeScript
        </div>
        <h1
          className="display"
          style={{ marginTop: 14, fontWeight: 800, fontSize: 54, lineHeight: 1.02, letterSpacing: '-0.025em', color: tone.ink }}
        >
          {UMBRELLA.proposition}
        </h1>
        <p style={{ marginTop: 16, fontSize: 16, lineHeight: 1.5, color: tone.text, width: 380 }}>{heroLine()}</p>
        <div className="display" style={{ marginTop: 'auto', fontWeight: 500, fontSize: 13, color: tone.link }}>
          {address(SITE_URL)}
        </div>
      </div>
    </div>
  )
}

/** Props of a product row's two cards. */
interface ProductCardProps extends ToneProps {
  /** The product */
  id: ProductId
  /** Width in CSS pixels */
  width: number
  /** Height in CSS pixels */
  height: number
  /** Where the card sits in its block */
  seat: Seat
}

/**
 * Left half of a product's unit: what it ends and what it gives, linked to the product page.
 * The name leads, so the card needs no label to say where it goes.
 * @param props - See {@link ProductCardProps}
 * @param props.id - The product
 * @param props.width - Width in CSS pixels
 * @param props.height - Height in CSS pixels
 * @param props.seat - Where the card sits in its block
 * @param props.tone - The theme's colours
 * @returns The pitch card
 */
function Pitch({ id, width, height, seat, tone }: ProductCardProps) {
  const product = getProduct(id)
  const pitch = PRODUCT_PITCHES[id]
  const h = hues[id]
  return (
    <div style={{ width }}>
      <div className="card" style={{ height, padding: '26px 28px', ...seatStyle(seat, tone) }}>
        <div className="glow" style={{ background: `radial-gradient(380px 220px at 0 0, ${tone.glow(h, 1)}, transparent 70%)` }} />
        <div className="eyebrow" style={{ position: 'relative' }}>
          <Glyph product={id} size={20} id={`pitch-${id}`} />
          <span style={{ color: tone.accent(h), fontWeight: 600 }}>{product.name}</span>
          <span>· {PRODUCT_DESCRIPTORS[id]}</span>
        </div>
        <p
          className="display"
          style={{
            position: 'relative',
            marginTop: 20,
            fontSize: 19,
            color: tone.muted,
            textDecoration: 'line-through',
            textDecorationColor: tone.stroke(h),
            textDecorationThickness: 2,
          }}
        >
          {pitch.pain}
        </p>
        <p
          className="display"
          style={{
            position: 'relative',
            marginTop: 8,
            fontSize: 31,
            lineHeight: 1.1,
            fontWeight: 700,
            color: tone.ink,
            letterSpacing: '-0.012em',
          }}
        >
          {pitch.fix}
        </p>
        <div style={{ position: 'absolute', left: 28, bottom: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
          {pitch.model.map((part, i) => (
            <span key={part} style={{ display: 'contents' }}>
              {i > 0 ? <span className="flow">{pitch.flow === 'two-way' ? '⟷' : '⟶'}</span> : null}
              <span
                className="chip"
                style={i === 1 ? { borderColor: tone.stroke(h), color: tone.accent(h), background: hsl(h, 70, 50, 0.12) } : {}}
              >
                {part}
              </span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

/** What each proof card shows running, drawn edge to edge at the height the card leaves for it. */
const PROOF_VIEW: Record<ProductId, (height: number, tone: Tone) => ReactNode> = {
  workspace: (height, tone) => (
    <div
      className="mono"
      style={{
        height,
        background: tone.band,
        padding: '22px 22px',
        fontSize: 12,
        lineHeight: 2.25,
        color: tone.text,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
    >
      {STATIONS.map((station) => (
        <div
          key={station.id}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, whiteSpace: 'nowrap' }}
        >
          <span>
            <span style={{ color: tone.accent(hues.workspace) }}>$</span> {station.command}
          </span>
          <span style={{ color: tone.faint, fontSize: 10.5 }}># {station.name.toLowerCase()}</span>
        </div>
      ))}
    </div>
  ),
  forge: (height, tone) => (
    <img
      src={dataUri(join(ROOT, tone.forgePoster), 'image/webp')}
      style={{ width: '100%', height, objectFit: 'cover', display: 'block' }}
      alt=""
    />
  ),
  features: (height) => (
    <img
      src={dataUri(join(ROOT, 'assets/media/koi-pond/hero-still.webp'), 'image/webp')}
      style={{ width: '100%', height, objectFit: 'cover', display: 'block' }}
      alt=""
    />
  ),
}

/** Height of a proof card's caption, under its picture. */
const CAPTION_HEIGHT = 76

/**
 * Right half of a product's unit: something running that proves it, edge to
 * edge, captioned with what it proves, like the preview of a link.
 * @param props - See {@link ProductCardProps}
 * @param props.id - The product
 * @param props.width - Width in CSS pixels
 * @param props.height - Height in CSS pixels
 * @param props.seat - Where the card sits in its block
 * @param props.tone - The theme's colours
 * @returns The proof card
 */
function Proof({ id, width, height, seat, tone }: ProductCardProps) {
  const proof = productProof(id)
  return (
    <div style={{ width }}>
      <div className="card" style={{ height, display: 'flex', flexDirection: 'column', ...seatStyle(seat, tone) }}>
        {PROOF_VIEW[id](height - CAPTION_HEIGHT, tone)}
        <div style={{ height: CAPTION_HEIGHT, padding: '0 22px', display: 'flex', alignItems: 'center' }}>
          <p className="display" style={{ fontSize: 16.5, lineHeight: 1.3, fontWeight: 600, color: tone.ink, textWrap: 'balance' }}>
            {proof.title}
          </p>
        </div>
      </div>
    </div>
  )
}

/** One card to draw: its file name and the page that holds it. */
interface Shot {
  file: string
  html: string
}

/**
 * Every card in one theme, as a page to screenshot.
 * @param tone - The theme's colours
 * @returns The cards in README order
 */
function shots(tone: Tone): Shot[] {
  const list: Shot[] = [{ file: cardFile('hero', tone.theme), html: page(BLOCK_WIDTH, tone, <Hero tone={tone} />) }]
  const proofWidth = BLOCK_WIDTH - PITCH_WIDTH
  // why: each product is a unit of its own, a paragraph apart, so every card has the block's outer edges on top and bottom
  const edges = { top: true, bottom: true }
  for (const product of PRODUCTS) {
    list.push({
      file: cardFile(`${product.id}-pitch`, tone.theme),
      html: page(
        PITCH_WIDTH,
        tone,
        <Pitch id={product.id} width={PITCH_WIDTH} height={PRODUCT_ROW_HEIGHT} seat={{ ...edges, left: true, right: false }} tone={tone} />
      ),
    })
    list.push({
      file: cardFile(`${product.id}-proof`, tone.theme),
      html: page(
        proofWidth,
        tone,
        <Proof id={product.id} width={proofWidth} height={PRODUCT_ROW_HEIGHT} seat={{ ...edges, left: false, right: true }} tone={tone} />
      ),
    })
  }
  return list
}

/**
 * Screenshots every card in both themes at twice its size on a transparent
 * ground, writes each as WebP and removes the files no card draws any more.
 * @throws {Error} When a card's fonts are not installed, so it would be drawn in a fallback face
 */
async function drawCards(): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? chromium.executablePath() })
  const drawn = createSet<string>()
  try {
    const tab = await browser.newPage({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 2 })
    for (const shot of README_THEMES.flatMap((theme) => shots(TONES[theme]))) {
      await tab.setContent(shot.html, { waitUntil: 'load' })
      const missing: string[] = await tab.evaluate(FONT_PROBE)
      const element = await tab.$('#shot')
      if (element === null) throw createError(`${shot.file}: the page holds no card`)
      const png = await element.screenshot({ omitBackground: true })
      if (missing.length > 0) throw createError(`${shot.file}: install ${missing.join(', ')}; the card would be drawn in a fallback face`)
      await sharp(png).webp({ quality: 90, alphaQuality: 100 }).toFile(join(OUT, shot.file))
      drawn.add(shot.file)
    }
  } finally {
    await browser.close()
  }
  for (const file of readdirSync(OUT)) if (!drawn.has(file)) rmSync(join(OUT, file))
}

/** Draws the cards unless `--readme` is given, then rewrites the README's blocks. */
async function main(): Promise<void> {
  if (!process.argv.includes('--readme')) {
    await drawCards()
    logger.info(`Drew the README cards into ${README_MEDIA_DIR}`)
  }
  writeFileSync(README, writeBlocks(readFileSync(README, 'utf8')))
  logger.info('Wrote the README blocks')
}

main().catch((error: unknown) => {
  logger.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
