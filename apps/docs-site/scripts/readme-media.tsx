#!/usr/bin/env node
/**
 * Draws the root README's cards from the site's own sources and lays them out in the README.
 *
 * The cards, their words and their links are declared in `src/lib/readme-cards.ts`;
 * this script draws each with the landing's own components, screenshots it in
 * Chromium with a transparent ground and writes it as WebP under
 * `assets/media/readme`, then rewrites each README block between its markers.
 *
 * Usage: `npm run readme-media` from `apps/docs-site`; set `CHROMIUM` to use a
 * browser other than Playwright's own. `--readme` rewrites the README blocks
 * without drawing the cards.
 */
import type { ReactNode } from 'react'
import type { Motion } from '../src/lib/brand-cube/motion'
import type { ProductId } from '../src/lib/products'
import type { ReadmeTile } from '../src/lib/readme-cards'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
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
  ENTRY_TILES,
  HERO_HEIGHT,
  heroLine,
  INVOLVE_TILES,
  PITCH_WIDTH,
  PRODUCT_DESCRIPTORS,
  PRODUCT_ROW_HEIGHT,
  PROOF_DEMO,
  productProof,
  README_MEDIA_DIR,
  TILE_HEIGHT,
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
const darkPalette = cubePaletteCss('.cube', hues).split('}.dark .cube{')[1].replace(/\}$/, '')

const dataUri = (path: string, type: string) => `data:${type};base64,${readFileSync(path).toString('base64')}`
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h},${s}%,${l}%,${a})`

/** Where a cell sits in its block: each side is the block's edge or shared with a neighbour. */
interface Seat {
  top: boolean
  right: boolean
  bottom: boolean
  left: boolean
}

const RIM = '1px solid rgba(148,163,184,.26)'
const SEAM = '1.5px dotted rgba(148,163,184,.5)'
const RADIUS = 18

/**
 * A cell's borders and corners: a rim and a rounded corner on the block's
 * outer edges, one dotted seam where it meets a neighbour to its right or
 * below, and nothing on the sides its left and upper neighbours already draw.
 * @param edge - Which of the cell's sides are the block's outer edges
 * @returns The cell's border and corner styles
 */
function seatStyle(edge: Seat) {
  const corner = (a: boolean, b: boolean) => (a && b ? RADIUS : 0)
  return {
    borderTop: edge.top ? RIM : 'none',
    borderLeft: edge.left ? RIM : 'none',
    borderRight: edge.right ? RIM : SEAM,
    borderBottom: edge.bottom ? RIM : SEAM,
    borderRadius: `${corner(edge.top, edge.left)}px ${corner(edge.top, edge.right)}px ${corner(edge.bottom, edge.right)}px ${corner(edge.bottom, edge.left)}px`,
  }
}

/** Shared stylesheet of every card. */
const CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:transparent}
body{font-family:Inter,system-ui,sans-serif;color:#e2e8f0;-webkit-font-smoothing:antialiased}
.cube{${darkPalette};--cube-gap:#0e1628}
.stroke-slate-400{stroke:#475569}.stroke-slate-900{stroke:#e2e8f0}.fill-slate-500{fill:#94a3b8}.fill-slate-200{fill:#334155}
.card{position:relative;overflow:hidden;border-radius:18px;border:1px solid rgba(148,163,184,.24);
  background:linear-gradient(180deg,#111a2e 0%,#0b1222 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.06)}
.glow{position:absolute;inset:0;pointer-events:none}
.mono{font-family:'JetBrains Mono',monospace}
.display{font-family:Lexend,system-ui,sans-serif}
.eyebrow{font-family:'JetBrains Mono',monospace;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#94a3b8;display:flex;align-items:center;gap:8px}
.dot{width:7px;height:7px;border-radius:50%;display:inline-block}
.chip{font-family:'JetBrains Mono',monospace;font-size:11.5px;padding:5px 10px;border-radius:999px;border:1px solid rgba(148,163,184,.3);color:#cbd5e1;white-space:nowrap}
.arrow{color:#64748b;font-size:13px}
.go{font-family:Lexend,sans-serif;font-weight:500;font-size:13px;display:flex;align-items:center;gap:6px}
`

/**
 * A page holding one card, sized to it.
 * @param width - The card's width in CSS pixels
 * @param body - The card
 * @returns The page's HTML
 */
function page(width: number, body: ReactNode): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div id="shot" style="width:${width}px">${renderToStaticMarkup(<>{body}</>)}</div></body></html>`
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

/**
 * The opening card: name, proposition, the cube with each product on its face.
 * @returns The hero card
 */
function Hero() {
  const W = BLOCK_WIDTH
  const H = HERO_HEIGHT
  const view = { cx: 618, cy: 200, s: 0.47 }
  const { anchors, svg } = heroCube(view)
  const callout: Record<ProductId, Point> = {
    workspace: { x: 686, y: 34 },
    forge: { x: 432, y: 306 },
    features: { x: 686, y: 306 },
  }
  return (
    <div className="card" style={{ width: W, height: H }}>
      <div
        className="glow"
        style={{
          background: `radial-gradient(360px 260px at 620px 200px, rgba(59,130,246,.22), transparent 70%), radial-gradient(420px 300px at 0 0, rgba(99,102,241,.14), transparent 70%)`,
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
            <g key={p.id} stroke={hsl(hues[p.id], 70, 60, 0.75)} fill="none" strokeWidth={1}>
              <polyline points={`${ax},${ay} ${p.id === 'forge' ? ax - 30 : ax + (ex - ax) * 0.2},${ty} ${ex},${ty}`} />
              <circle cx={ax} cy={ay} r={3} fill={hsl(hues[p.id], 70, 62)} stroke="none" />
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
              <div className="display" style={{ fontWeight: 600, fontSize: 15, color: '#f1f5f9' }}>
                {p.name}
              </div>
              <div className="mono" style={{ fontSize: 9.5, letterSpacing: '.08em', whiteSpace: 'nowrap', color: hsl(hues[p.id], 60, 70) }}>
                {PRODUCT_DESCRIPTORS[p.id].toUpperCase()}
              </div>
            </div>
          </div>
        )
      })}
      <div style={{ position: 'absolute', left: 40, top: 34, bottom: 34, width: 440, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img src={dataUri(join(ROOT, 'assets/logo/hf-dark.svg'), 'image/svg+xml')} width={30} height={30} alt="" />
          <span
            className="display"
            style={{
              fontWeight: 600,
              fontSize: 19,
              background: 'linear-gradient(90deg,#a78bfa,#60a5fa)',
              WebkitBackgroundClip: 'text',
              color: 'transparent',
            }}
          >
            {UMBRELLA.name}
          </span>
        </div>
        <div className="eyebrow" style={{ marginTop: 'auto' }}>
          <span className="dot" style={{ background: '#3b82f6' }} />
          Open source · MIT · TypeScript
        </div>
        <h1
          className="display"
          style={{ marginTop: 14, fontWeight: 800, fontSize: 54, lineHeight: 1.02, letterSpacing: '-0.025em', color: '#f8fafc' }}
        >
          {UMBRELLA.proposition}
        </h1>
        <p style={{ marginTop: 16, fontSize: 15, lineHeight: 1.55, color: '#cbd5e1', width: 360 }}>{heroLine()}</p>
        <div className="go" style={{ marginTop: 'auto', color: '#93c5fd' }}>
          {address(SITE_URL)} <span>→</span>
        </div>
      </div>
    </div>
  )
}

/** Props of a product row's two cards. */
interface ProductCardProps {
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
 * @param props - See {@link ProductCardProps}
 * @param props.id - The product
 * @param props.width - Width in CSS pixels
 * @param props.height - Height in CSS pixels
 * @param props.seat - Where the card sits in its block
 * @returns The pitch card
 */
function Pitch({ id, width, height, seat }: ProductCardProps) {
  const product = getProduct(id)
  const pitch = PRODUCT_PITCHES[id]
  const h = hues[id]
  return (
    <div style={{ width }}>
      <div className="card" style={{ height, padding: '26px 28px', ...seatStyle(seat) }}>
        <div className="glow" style={{ background: `radial-gradient(380px 220px at 0 0, ${hsl(h, 80, 50, 0.2)}, transparent 70%)` }} />
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="eyebrow">
            <Glyph product={id} size={20} id={`pitch-${id}`} />
            <span style={{ color: hsl(h, 70, 65), fontWeight: 600 }}>{product.name}</span>
            <span>· {PRODUCT_DESCRIPTORS[id]}</span>
          </div>
          <div className="go" style={{ color: hsl(h, 70, 70) }}>
            Why {product.name} →
          </div>
        </div>
        <p
          className="display"
          style={{
            position: 'relative',
            marginTop: 22,
            fontSize: 17,
            color: '#8494ab',
            textDecoration: 'line-through',
            textDecorationColor: hsl(h, 70, 55),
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
            fontSize: 29,
            lineHeight: 1.12,
            fontWeight: 700,
            color: '#f8fafc',
            letterSpacing: '-0.01em',
          }}
        >
          {pitch.fix}
        </p>
        <div style={{ position: 'absolute', left: 28, bottom: 24, display: 'flex', alignItems: 'center', gap: 8 }}>
          {pitch.model.map((part, i) => (
            <span key={part} style={{ display: 'contents' }}>
              {i > 0 ? <span className="arrow">{pitch.flow === 'two-way' ? '⟷' : '⟶'}</span> : null}
              <span
                className="chip"
                style={i === 1 ? { borderColor: hsl(h, 70, 55), color: hsl(h, 80, 75), background: hsl(h, 70, 50, 0.12) } : {}}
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

/** Props of {@link Window}. */
interface WindowProps {
  /** What the address bar shows */
  address: string
  /** The view inside the frame */
  children: ReactNode
  /** Height of the view in CSS pixels */
  height: number
}

/**
 * A browser window frame around a real view.
 * @param props - See {@link WindowProps}
 * @param props.address - What the address bar shows
 * @param props.children - The view inside the frame
 * @param props.height - Height of the view in CSS pixels
 * @returns The framed view
 */
function Window({ address, children, height }: WindowProps) {
  return (
    <div style={{ borderRadius: 10, border: '1px solid rgba(148,163,184,.25)', overflow: 'hidden', background: '#0a0f1c' }}>
      <div
        style={{
          height: 24,
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          padding: '0 9px',
          borderBottom: '1px solid rgba(148,163,184,.18)',
        }}
      >
        {['#f87171', '#fbbf24', '#34d399'].map((c) => (
          <span key={c} className="dot" style={{ background: c, width: 7, height: 7 }} />
        ))}
        <span
          className="mono"
          style={{
            marginLeft: 8,
            fontSize: 9.5,
            color: '#94a3b8',
            background: 'rgba(148,163,184,.1)',
            padding: '2px 8px',
            borderRadius: 999,
          }}
        >
          {address}
        </span>
      </div>
      <div style={{ height, overflow: 'hidden', position: 'relative' }}>{children}</div>
    </div>
  )
}

/** What each proof card shows running, drawn at the height the card leaves for it. */
const PROOF_VIEW: Record<ProductId, (h: number) => ReactNode> = {
  workspace: (h) => (
    <div
      className="mono"
      style={{
        height: h,
        borderRadius: 10,
        border: '1px solid rgba(148,163,184,.25)',
        background: '#0a0f1c',
        padding: '12px 14px',
        fontSize: 11,
        lineHeight: 2.05,
        color: '#cbd5e1',
      }}
    >
      {STATIONS.map((station) => (
        <div
          key={station.id}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, whiteSpace: 'nowrap' }}
        >
          <span>
            <span style={{ color: hsl(hues.workspace, 70, 60) }}>$</span> {station.command}
          </span>
          <span style={{ color: '#64748b', fontSize: 9.5 }}># {station.name.toLowerCase()}</span>
        </div>
      ))}
    </div>
  ),
  forge: (h) => (
    <div style={{ height: h, borderRadius: 10, border: '1px solid rgba(148,163,184,.25)', overflow: 'hidden', background: '#0a0f1c' }}>
      <img
        src={dataUri(join(ROOT, 'assets/media/forge-mirror/poster.dark.webp'), 'image/webp')}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        alt=""
      />
    </div>
  ),
  features: (h) => (
    <Window address={address(productProof('features').href)} height={h - 26}>
      <img
        src={dataUri(join(ROOT, 'assets/media/koi-pond/hero-still.webp'), 'image/webp')}
        style={{ width: '100%', display: 'block', marginTop: -10 }}
        alt=""
      />
      <span
        className="mono"
        style={{
          position: 'absolute',
          left: 8,
          top: 8,
          fontSize: 9,
          color: '#e2e8f0',
          background: 'rgba(2,6,23,.7)',
          padding: '2px 7px',
          borderRadius: 999,
          display: 'flex',
          gap: 5,
          alignItems: 'center',
        }}
      >
        <span className="dot" style={{ background: '#34d399', width: 5, height: 5 }} /> Live demo · {PROOF_DEMO.title}
      </span>
    </Window>
  ),
}

/**
 * Right half of a product's unit: something running that proves it, linked to it.
 * @param props - See {@link ProductCardProps}
 * @param props.id - The product
 * @param props.width - Width in CSS pixels
 * @param props.height - Height in CSS pixels
 * @param props.seat - Where the card sits in its block
 * @returns The proof card
 */
function Proof({ id, width, height, seat }: ProductCardProps) {
  const proof = productProof(id)
  const h = hues[id]
  return (
    <div style={{ width }}>
      <div className="card" style={{ height, padding: '22px 22px', ...seatStyle(seat) }}>
        <div className="glow" style={{ background: `radial-gradient(260px 200px at 100% 0, ${hsl(h, 80, 50, 0.12)}, transparent 70%)` }} />
        <div className="eyebrow" style={{ position: 'relative', color: '#6ee7b7' }}>
          <span className="dot" style={{ background: '#10b981', boxShadow: '0 0 0 3px rgba(16,185,129,.2)' }} />
          Running now
        </div>
        <p className="display" style={{ position: 'relative', marginTop: 8, fontSize: 15, fontWeight: 600, color: '#f1f5f9' }}>
          {proof.title}
        </p>
        <div style={{ position: 'relative', marginTop: 12 }}>{PROOF_VIEW[id](height - 136)}</div>
        <div className="go" style={{ position: 'absolute', left: 22, bottom: 18, color: hsl(h, 70, 70) }}>
          {proof.go} ↗
        </div>
      </div>
    </div>
  )
}

/** Line icons of the tiles, drawn on a 24px grid. */
const ICON: Record<ReadmeTile['icon'], string> = {
  docs: 'M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5C4.7 20 4 19.3 4 18.5v-13ZM13 4h5.5c.8 0 1.5.7 1.5 1.5v13c0 .8-.7 1.5-1.5 1.5H13V4Z',
  guides: 'M12 3v18M12 5h6l2 2.5L18 10h-6M12 13H6l-2 2.5L6 18h6',
  libraries: 'M12 3 20 7.5 12 12 4 7.5 12 3ZM4 12l8 4.5 8-4.5M4 16.5 12 21l8-4.5',
  demos: 'M4 5h16v11H4zM9 20h6M12 16v4M10 8.5v4l3.5-2-3.5-2Z',
  question:
    'M12 21a9 9 0 1 0-9-9c0 1.6.4 3.1 1.2 4.4L3 21l4.6-1.2A9 9 0 0 0 12 21ZM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.3M12 16.5h.01',
  idea: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z',
  bug: 'M8 8a4 4 0 0 1 8 0v1H8V8ZM7 10h10v5a5 5 0 0 1-10 0v-5ZM12 10v10M3 13h4M17 13h4M4 7l3 2M20 7l-3 2M4 19l3-2M20 19l-3-2',
  contribute: 'M6 3v12M6 15a3 3 0 1 0 0 6 3 3 0 0 0 0-6ZM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 9c0 5-6 4-12 6',
}

/** Props of {@link Tile}. */
interface TileProps {
  /** What the tile shows */
  tile: ReadmeTile
  /** Width in CSS pixels */
  width: number
  /** Where the tile sits in its row */
  seat: Seat
}

/**
 * One tile of a row of entry points.
 * @param props - See {@link TileProps}
 * @param props.tile - What the tile shows
 * @param props.tile.icon - Which line icon it carries
 * @param props.tile.label - What it opens, in a word
 * @param props.tile.note - What the reader finds there
 * @param props.tile.hue - Hue of its glow and icon, in degrees
 * @param props.width - Width in CSS pixels
 * @param props.seat - Where the tile sits in its row
 * @returns The tile card
 */
function Tile({ tile: { icon, label, note, hue }, width, seat }: TileProps) {
  return (
    <div style={{ width }}>
      <div className="card" style={{ height: TILE_HEIGHT, padding: '18px 18px', ...seatStyle(seat) }}>
        <div className="glow" style={{ background: `radial-gradient(160px 110px at 0 0, ${hsl(hue, 80, 55, 0.16)}, transparent 70%)` }} />
        <svg
          width={26}
          height={26}
          viewBox="0 0 24 24"
          fill="none"
          stroke={hsl(hue, 75, 68)}
          strokeWidth={1.6}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ position: 'relative' }}
        >
          <path d={ICON[icon]} />
        </svg>
        <div
          className="display"
          style={{
            position: 'relative',
            marginTop: 12,
            fontWeight: 600,
            fontSize: 18,
            color: '#f8fafc',
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          {label} <span style={{ color: hsl(hue, 70, 70), fontWeight: 400 }}>→</span>
        </div>
        <div style={{ position: 'relative', marginTop: 4, fontSize: 12.5, color: '#94a3b8', whiteSpace: 'nowrap' }}>{note}</div>
      </div>
    </div>
  )
}

/** One card to draw: its file name and the page that holds it. */
interface Shot {
  name: string
  html: string
}

/**
 * Every card, as a page to screenshot.
 * @returns The cards in README order
 */
function shots(): Shot[] {
  const list: Shot[] = [{ name: 'hero', html: page(BLOCK_WIDTH, <Hero />) }]
  const proofWidth = BLOCK_WIDTH - PITCH_WIDTH
  PRODUCTS.forEach((product, row) => {
    const top = row === 0
    const bottom = row === PRODUCTS.length - 1
    list.push({
      name: `${product.id}-pitch`,
      html: page(
        PITCH_WIDTH,
        <Pitch id={product.id} width={PITCH_WIDTH} height={PRODUCT_ROW_HEIGHT} seat={{ top, bottom, left: true, right: false }} />
      ),
    })
    list.push({
      name: `${product.id}-proof`,
      html: page(
        proofWidth,
        <Proof id={product.id} width={proofWidth} height={PRODUCT_ROW_HEIGHT} seat={{ top, bottom, left: false, right: true }} />
      ),
    })
  })
  for (const row of [ENTRY_TILES, INVOLVE_TILES]) {
    const width = BLOCK_WIDTH / row.length
    row.forEach((tile, i) => {
      const seat = { top: true, bottom: true, left: i === 0, right: i === row.length - 1 }
      list.push({ name: tile.name, html: page(width, <Tile tile={tile} width={width} seat={seat} />) })
    })
  }
  return list
}

/**
 * Screenshots every card at twice its size on a transparent ground and writes it as WebP.
 * @throws {Error} When a card's fonts are not installed, so it would be drawn in a fallback face
 */
async function drawCards(): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? chromium.executablePath() })
  try {
    const tab = await browser.newPage({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 2 })
    for (const shot of shots()) {
      await tab.setContent(shot.html, { waitUntil: 'load' })
      const missing: string[] = await tab.evaluate(FONT_PROBE)
      const element = await tab.$('#shot')
      if (element === null) throw createError(`${shot.name}: the page holds no card`)
      const png = await element.screenshot({ omitBackground: true })
      if (missing.length > 0) throw createError(`${shot.name}: install ${missing.join(', ')}; the card would be drawn in a fallback face`)
      await sharp(png)
        .webp({ quality: 90, alphaQuality: 100 })
        .toFile(join(OUT, `${shot.name}.webp`))
    }
  } finally {
    await browser.close()
  }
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
