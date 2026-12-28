/**
 * The overlay renderer MarkupHost registers with the viewer. A module constant,
 * so re-registering never hands the viewer a new component type and the open
 * editor on a page is never remounted mid-sentence.
 */

import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { PageOverlayContext } from '@renderer/components/viewer';
import { NoteLayer } from './note-layer';

export const NOTE_OVERLAY_ID = 'markup-comments';

export function renderNoteLayer(context: PageOverlayContext): ReactNode {
  return createElement(NoteLayer, { context });
}
