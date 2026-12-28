/** Lane C's renderer entry point: the two stamping dock panels and their parts. */

export { BatesPanel } from './bates-panel';
export { StampsPanel } from './stamps-panel';
export { useStampsTitle } from './stamps-title';
export type { StampSectionProps } from './stamps-panel';
export { TextToolsHost } from './text-tools-host';
export { disarmTextTool, requestTextTool, useArmedTextTool } from './panel-request';
export type { TextTool } from './panel-request';

export { useStampRunner } from './use-stamp-runner';
export type { StampRunner } from './use-stamp-runner';
export { useMarkOverlay } from './use-mark-overlay';
export { usePlacement, pdfPointOf, rectBetween } from './use-placement';
export type { Placement, PlacementMode, PlacedPoint, PlacedRect } from './use-placement';
export { ClickSurface, PlacementSurface } from './placement-surface';
export {
  AnchoredMark,
  BandMark,
  CentredMark,
  CornerMark,
  RectMark,
  StampMark,
} from './mark-preview';
export type { MarkText } from './mark-preview';
export {
  ActionButton,
  Caution,
  ChoiceField,
  Field,
  Hint,
  NumberField,
  Problem,
  Receipt,
  RunStatus,
  Section,
  StampActions,
  TextField,
  Toggle,
  Working,
} from './stamp-views';
export { ALL_PAGES, describePageCount, everyPage, parsePageRange } from './page-range';
export type { PageRangeResult } from './page-range';
export { nextExhibitLabel } from './exhibit-label';
export {
  batesMemory,
  exhibitMemory,
  rememberBates,
  rememberExhibit,
  startingBatesForm,
  startingExhibitState,
} from './stamp-settings';
export type { BatesMemory, ExhibitMemory } from './stamp-settings';
