import type { Mark } from './banner'

/** Everything a scene tells the card stage: one package's identity, composed for a link preview. */
export interface CardConfig {
  /** The name of the site the card links to, set small over the package. */
  site: string
  /** The site's own mark, drawn beside its name. */
  siteMark: Mark
  /** The scope the name sits under, such as `@hyperfrontend/`. */
  prefix: string
  /** The package's name without its scope. */
  name: string
  /** One line saying what the package is for. */
  tagline: string
  /** The package's mark. */
  mark: Mark
  /** Short facts set as pills under the tagline, such as the runtimes the package supports. */
  facets: readonly string[]
}
