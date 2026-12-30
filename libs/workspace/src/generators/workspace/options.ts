/** What the `workspace` generator takes. */
export interface WorkspaceGeneratorOptions {
  /**
   * Write a first hooks configuration, ignore the clone's local hooks file, and install its Git
   * hooks into the clone
   *
   * @default false
   */
  hooks?: boolean
  /**
   * With hooks, add the root prepare script that installs them on every install
   *
   * @default false
   */
  prepare?: boolean
  /**
   * Skip formatting the generated files
   *
   * @default false
   */
  skipFormat?: boolean
}
