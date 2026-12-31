/** What the `library` generator takes. */
export interface LibraryGeneratorOptions {
  /**
   * The name of the library, which names its directory and, with the scope, its package
   *
   * @positional 1
   */
  name: string
  /**
   * The directory the library is created under, such as `libs/utils`
   *
   * @default 'libs'
   */
  directory?: string
  /** The npm scope of the package, such as `@acme`, with or without its `@`; the scope of the root manifest's name when unset, or none when that name has no scope */
  scope?: string
  /** The project's name, as tasks address it; the library's name when unset */
  projectName?: string
  /** The package's name; the library's name under the scope when unset */
  packageName?: string
  /** A description of the library, written to its package.json */
  description?: string
  /** The tags the module boundaries read; comma-separated on the command line, such as `type:util,scope:internal` */
  tags?: string[]
  /**
   * Whether the generator named `make-publishable` runs on the library next
   *
   * @default false
   */
  publishable?: boolean
  /** npm keywords for the package, handed to `make-publishable` */
  keywords?: string[]
  /** The bundle formats the package builds, among `esm`, `cjs`, `iife` and `umd`, handed to `make-publishable` */
  formats?: string[]
  /**
   * Skip formatting the generated files
   *
   * @default false
   */
  skipFormat?: boolean
}
