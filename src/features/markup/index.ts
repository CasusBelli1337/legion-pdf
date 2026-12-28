/**
 * The quick markup tools' public surface — what the floating quick-tools bar
 * and the shell use. Highlight and Comment are armed through the store; the
 * host does the rest while a document is open.
 */

export { MarkupHost } from './markup-host';
export { armMarkupTool, armedMarkupTool, disarmMarkupTool, useMarkupTool } from './markup-tool';
export type { MarkupTool, MarkupToolState, MarkupToolStore } from './markup-tool';
