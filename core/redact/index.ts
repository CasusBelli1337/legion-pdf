/**
 * The redaction engine's public surface. electron/ipc/redact.ts imports from
 * here and nowhere else, so the main-process half of true redaction stays one
 * greppable list.
 */

export { PHASE_RASTERIZE, PHASE_REBUILD, PHASE_VERIFY, applyRedactions } from './apply';
export type { RedactPorts, RedactProgress, RedactionOutcome } from './apply';
export { proveSavedBars } from './saved-proof';
export { burnRects } from './burn';
export type { BurnResult } from './burn';
export { REDACTED_TITLE, carryMetadata, redactTitles } from './carry-over';
export {
  assertRasterMatchesPage,
  displayRectToPixels,
  imagePlacement,
  pdfRectToPixels,
  userRectToDisplay,
} from './geometry';
export type { ImagePlacement } from './geometry';
export { rebuildWithImagePages } from './image-pages';
export type { BurnedRaster, RebuildResult } from './image-pages';
export { pageContentStreams, shownCharactersOn } from './page-content';
export { instancesByString, planRedactions, verificationStrings } from './plan';
export type { RedactionPlan } from './plan';
export { decodePng, toOpaqueRgb } from './png-decode';
export type { DecodedPng } from './png-decode';
export { encodeRgbPng } from './png-encode';
export { recognitionCopy } from './recognition-copy';
export { countEachOccurrence, encodingsOf, scannableText } from './residue-scan';
export {
  NoRedactionMarksError,
  RedactionGeometryError,
  RedactionNotVerifiedError,
  UnsupportedRedactionRasterError,
} from './types';
export type { BurnedPage, PageRaster, PixelRect, RgbImage } from './types';
export { allowedCarriersFor, assertVerified, censusOf, verifyRedaction } from './verify';
export { carrierEntries, findTermCarriers, quotes } from './carriers';
export { HISTORY_WHERE, historyHits } from './history';
export { buildRedactionReport } from './report-pdf';
export { maskTerms, reportSections } from './report-lines';
export type { ReportInput, ReportSection } from './report-lines';
export type { VerifyRequest, VerifyTarget } from './verify';
