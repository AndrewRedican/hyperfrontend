/** A bundle format the build writes. */
export type BundleFormat = 'esm' | 'cjs' | 'iife' | 'umd'

/** What the `make-publishable` generator takes. */
export interface MakePublishableGeneratorOptions {
  /**
   * The project made publishable
   *
   * @positional 1
   */
  project: string
  /**
   * The bundle formats the package builds, each a `BundleFormat`
   *
   * @default ['esm', 'cjs']
   */
  formats?: string[]
  /** The global an `iife` or `umd` bundle registers under, such as `AcmeMyUtils`; the scope and the name joined as one class name when unset */
  globalName?: string
  /**
   * The entry the `iife` and `umd` bundles are built from, such as `./browser`
   *
   * @default '.'
   */
  bundleEntry?: string
  /** npm keywords; the package's own, else its name, its scope and `typescript`, when unset */
  keywords?: string[]
  /** The Node.js range the package declares; its own, else `>=22.24.0`, when unset */
  nodeEngine?: string
  /**
   * The executor of the `build` target
   *
   * @default '@hyperfrontend/workspace:build'
   */
  buildExecutor?: string
  /**
   * The directory the e2e project is created under
   *
   * @default 'e2e'
   */
  e2eDirectory?: string
  /**
   * Skip creating the e2e project
   *
   * @default false
   */
  skipE2E?: boolean
  /**
   * Skip formatting the generated files
   *
   * @default false
   */
  skipFormat?: boolean
}
