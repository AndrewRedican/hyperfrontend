/**
 * Options for the publish executor.
 */
export interface PublishExecutorOptions {
  /**
   * Run in dry-run mode without actually publishing, showing what would be published.
   *
   * @default false
   */
  dryRun?: boolean
  /** Custom npm registry URL. Defaults to the registry npm is configured with. */
  registry?: string
  /**
   * NPM dist-tag to publish with, such as `next` or `beta`.
   *
   * @default 'latest'
   */
  tag?: string
  /**
   * Publish access level for scoped packages.
   *
   * @default 'public'
   */
  access?: 'public' | 'restricted'
  /** One-time password for npm 2FA */
  otp?: string
  /**
   * Attach a provenance statement signed with the CI identity token. A dry run passes the flag
   * too; npm signs only when it uploads.
   *
   * @default false
   */
  provenance?: boolean
}
