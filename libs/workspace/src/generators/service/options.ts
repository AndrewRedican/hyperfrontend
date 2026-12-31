/** What the `service` generator takes. */
export interface ServiceGeneratorOptions {
  /**
   * The name of the service, which names its directory and, with the scope of the root manifest,
   * its package
   *
   * @positional 1
   */
  name: string
  /**
   * The directory the service is created under, such as `apps/internal`
   *
   * @default 'apps'
   */
  directory?: string
  /** The project's name, as tasks address it; the service's name when unset */
  projectName?: string
  /** A description of the service, written to its package.json */
  description?: string
  /** The tags the module boundaries read; comma-separated on the command line, such as `type:app,scope:internal` */
  tags?: string[]
  /**
   * Write a service that also runs a turn on an interval: the turn in a file of its own, the
   * schedule beside the listener, a readiness check that holds once a turn has completed, and specs
   * that drive the turn on a stand-in clock
   *
   * @default false
   */
  schedule?: boolean
  /**
   * Skip formatting the generated files
   *
   * @default false
   */
  skipFormat?: boolean
}
