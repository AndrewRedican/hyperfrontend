/** What the `hooks` generator takes. */
export interface HooksGeneratorOptions {
  /**
   * Replace a hook file that neither this generator nor Lefthook wrote
   *
   * @default false
   */
  force?: boolean
  /**
   * Skip formatting the configuration written
   *
   * @default false
   */
  skipFormat?: boolean
}
