import type { Product } from '@/lib/products'
import { TrackedLink } from '@/components/analytics/tracked-link'
import { ProductViews } from '@/components/products/product-views'
import { THEMED_MEDIA_CLASS, THEMED_MEDIA_DARK_CLASS, THEMED_MEDIA_LIGHT_CLASS } from '@/lib/themed-media'

/** Where the mirror animation's files are served. */
const MIRROR_MEDIA = '/media/forge-mirror'

/** The animation's drawn size, so its box holds its shape before it arrives. */
const MIRROR_SIZE = { width: 640, height: 360 }

/** What the animation shows, for a reader who cannot see it. */
const MIRROR_ALT =
  'A laptop pushes a commit to a Forge server, which passes a copy on to github.com. Then github.com goes dark; two more pushes still land on Forge and their copies wait at the break. When github.com returns, the copies cross and both hold the same history.'

/** Props for {@link ForgeHero}. */
export interface ForgeHeroProps {
  /** The Forge product */
  product: Product
  /** Where a reader tries it first: a running instance on their own machine */
  tryHref: string
}

/** Props for {@link MirrorPicture}. */
interface MirrorPictureProps {
  /** Which theme's files */
  theme: 'light' | 'dark'
}

/**
 * One theme's mirror animation: the still poster for a reader who asked for
 * less motion, the looping animation otherwise.
 *
 * @param props - See {@link MirrorPictureProps}
 * @param props.theme - Which theme's files
 * @returns The picture
 */
function MirrorPicture({ theme }: MirrorPictureProps) {
  return (
    <picture className={theme === 'light' ? THEMED_MEDIA_LIGHT_CLASS : THEMED_MEDIA_DARK_CLASS}>
      <source media="(prefers-reduced-motion: reduce)" srcSet={`${MIRROR_MEDIA}/poster.${theme}.webp`} />
      <img
        src={`${MIRROR_MEDIA}/hero.${theme}.gif`}
        width={MIRROR_SIZE.width}
        height={MIRROR_SIZE.height}
        alt={MIRROR_ALT}
        loading="eager"
        decoding="async"
        className="h-auto w-full"
      />
    </picture>
  )
}

/**
 * The top of the Forge page: the product's views, the proposition, how it
 * delivers it, the two first moves (see it running, try it locally), and the
 * mirror animation that shows the claim rather than restating it.
 *
 * @param props - See {@link ForgeHeroProps}
 * @param props.product - The Forge product
 * @param props.tryHref - Where a reader tries it first
 * @returns The hero
 */
export function ForgeHero({ product, tryHref }: ForgeHeroProps) {
  const [live] = product.evidence
  return (
    <section
      aria-labelledby="forge-title"
      className="mx-auto grid max-w-7xl grid-cols-1 gap-10 px-4 pt-10 pb-16 sm:px-6 lg:grid-cols-12 lg:items-center lg:gap-12 lg:px-8 lg:pt-16 lg:pb-24"
    >
      <div className="lg:col-span-6">
        <ProductViews product={product} current="why" descriptor="Git hosting" />
        <h1
          id="forge-title"
          className="mt-5 font-display text-4xl font-bold tracking-tight text-balance text-slate-900 sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08] dark:text-white"
        >
          {product.proposition}
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-relaxed text-pretty text-slate-600 dark:text-slate-300">{product.summary}</p>
        <div className="mt-8 flex flex-wrap gap-3">
          <TrackedLink
            href={live.href}
            event={{ kind: 'product', product: product.id, destination: live.kind }}
            external
            className="btn-primary gap-2"
          >
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-400" />
            See it running
          </TrackedLink>
          <TrackedLink
            href={tryHref}
            event={{ kind: 'product', product: product.id, destination: 'get-started' }}
            className="btn-secondary"
          >
            Try it on your machine
          </TrackedLink>
        </div>
        <p className="mt-6 text-sm text-slate-500 dark:text-slate-400">
          <code className="rounded-sm bg-slate-100 px-1.5 py-0.5 font-mono text-[0.8rem] text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            npm install {product.packageName}
          </code>
          <span className="ml-2">MIT licensed</span>
        </p>
      </div>
      <figure className="lg:col-span-6">
        <div className="forge-stage overflow-hidden rounded-2xl border border-slate-200 shadow-sm dark:border-slate-800">
          <span className={THEMED_MEDIA_CLASS}>
            <MirrorPicture theme="light" />
            <MirrorPicture theme="dark" />
          </span>
        </div>
        <figcaption className="mt-3 text-sm text-slate-500 dark:text-slate-400">
          GitHub goes down; pushes still land on Forge, and the mirror catches up when it returns.
        </figcaption>
      </figure>
    </section>
  )
}
