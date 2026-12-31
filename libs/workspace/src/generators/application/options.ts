/** What the `application` generator takes. */
export interface ApplicationGeneratorOptions {
  /**
   * The name of the application, which names its directory and, with the scope of the root
   * manifest, its package
   *
   * @positional 1
   */
  name: string
  /**
   * The directory the application is created under, such as `apps/internal`
   *
   * @default 'apps'
   */
  directory?: string
  /** The project's name, as tasks address it; the application's name when unset */
  projectName?: string
  /** A description of the application, written to its package.json */
  description?: string
  /** The tags the module boundaries read; comma-separated on the command line, such as `type:app,scope:internal` */
  tags?: string[]
  /**
   * Skip formatting the generated files
   *
   * @default false
   */
  skipFormat?: boolean
}
