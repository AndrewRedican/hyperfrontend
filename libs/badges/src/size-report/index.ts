/**
 * The size report's format: the types a report is written in, its bounds, and the check its writer and the service both run.
 *
 * @module @hyperfrontend/badges/size-report
 */
export type { SizeProblem } from './check'
export type {
  FileFormat,
  FileRole,
  Loaded,
  Shipped,
  SizedBundle,
  SizedEntry,
  SizedExport,
  SizedFile,
  SizeFailure,
  SizeFailureReason,
  SizeHeadlineEntry,
  SizeHeadlineFigure,
  SizeMeasuredWith,
  SizeReport,
  SizeSubject,
} from './types'
export { ANALYSER_FORMAT, SIZE_BOUNDS } from './bounds'
export { checkSizeFailure, checkSizeReport } from './check'
