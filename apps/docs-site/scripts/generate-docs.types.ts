/**
 * Result of extracting content from a file.
 */
export interface ContentExtractionResult {
  /** The extracted content */
  content: string
  /** Whether the source file exists */
  exists: boolean
}
