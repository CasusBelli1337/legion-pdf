/**
 * The viewer lane's public surface. Everything other lanes are allowed to use
 * is exported here — import from `components/viewer`, never from a file inside.
 */

export { ViewerNotice } from './viewer-notice';
export { PdfViewer } from './pdf-viewer';
export { SplitView } from './split-view';
export { hasTabDrag, tabDragId, TAB_DRAG_TYPE } from './tab-drag';
export { ViewerApiProvider } from './viewer-api';
export { useViewerApi, useViewerController } from './viewer-context';
export { finishPrint, preparePrint } from './print-controller';
export { forgetTabView } from './tab-view-state';
export { useViewNavSlot } from './view-nav-slot';
export { focusPageField, VIEW_SHORTCUTS, withViewer } from './view-commands';
export { textOnScreen } from './text-on-screen';
export { usePdfDocument, acquireDocument, releaseDocument } from './pdf-document-cache';
export { registerSelectionMenu, useRegisteredSelectionMenu } from './selection-menu-slot';
export type { SelectionMenuComponent, SelectionMenuSlotProps } from './selection-menu-slot';
export {
  ITEM_INDEX_ATTRIBUTE,
  PAGE_ATTRIBUTE,
  ROLE_ATTRIBUTE,
  renderedItemIndexes,
} from './text-layer-roles';
export type { PageRoleMap } from './text-layer-roles';
export type {
  Box,
  ClientPoint,
  PageOverlayContext,
  PageOverlayRenderer,
  SearchProgress,
  ViewerApi,
} from './viewer-types';
export type { PageGeometry, TransformMatrix } from './page-geometry';
export type { RelatedPlace, SearchSurvey } from './document-survey';
export type { FindReport } from './viewer-controller';
