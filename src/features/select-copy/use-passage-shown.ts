/**
 * Keeps the passage lit while its source label is being typed. The label box
 * takes the browser's one selection, and the highlight with it, so for that
 * long the same words are drawn through the viewer's overlay seam instead.
 */

import { createElement, useEffect } from 'react';
import type { ReactNode } from 'react';
import { useViewerApi } from '../../components/viewer';
import type { PageOverlayContext } from '../../components/viewer';
import type { SelectionPayload } from './selection-payload';

const OVERLAY_ID = 'cited-passage';

export function passageOn(
  context: Pick<PageOverlayContext, 'page' | 'toLocalBox'>,
  pages: SelectionPayload['pages']
): ReactNode {
  return pages
    .filter((page) => page.page === context.page)
    .flatMap((page) => page.quads)
    .map((quad, index) => {
      const { left, top, width, height } = context.toLocalBox(quad);
      return createElement('span', {
        key: index,
        'data-cited-passage': '',
        className: 'absolute bg-brand-500/40',
        style: { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` },
      });
    });
}

export function usePassageShown(
  payload: SelectionPayload | null | undefined,
  isEditing: boolean
): void {
  const api = useViewerApi();
  const pages = isEditing ? payload?.pages : undefined;
  useEffect(() => {
    if (api === null || pages === undefined) return;
    return api.registerOverlay(OVERLAY_ID, (context) => passageOn(context, pages));
    // The api object changes with every scroll; the overlay only depends on the document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api?.docId, pages]);
}
