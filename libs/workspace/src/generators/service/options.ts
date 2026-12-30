/** What the `service` generator takes. */
export interface ServiceGeneratorOptions {
  /** The name of the service, which names its directory and, with the scope of the root manifest, its package. Also the first positional argument. */
  name: string
  /** The directory the service is created under; `apps` when unset */
  directory?: string
  /** The project's name, as tasks address it; the service's name when unset */
  projectName?: string
  /** A description of the service, written to both manifests */
  description?: string
  /** The tags the module boundaries read; comma-separated on the command line */
  tags?: string[]
  /** Write a service that also runs a turn on an interval, with the turn in a file of its own */
  schedule?: boolean
  /** Skip formatting the generated files */
  skipFormat?: boolean
}
