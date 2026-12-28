/**
 * F-6 signatures — the section inside Stamps & Marks.
 *
 * Drag a signature out of the library onto the page (or click it, then click
 * the page; double-click it to keep placing copies until Esc). It lands as a LIVE object: select it, drag it, resize it by the
 * corner, delete it, put another one three pages later. None of it has touched
 * the PDF — the document only gets signed when the attorney saves, and saving
 * asks first, because after that the signature is page content like any other.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { PdfPoint, SignatureAsset } from '@shared/types';
import { PanelActions, PanelBody } from '@renderer/components/panel';
import { useViewerApi, type PageOverlayRenderer } from '@renderer/components/viewer';
import {
  ClickSurface,
  Hint,
  Problem,
  useMarkOverlay,
  type StampSectionProps,
} from '@renderer/features/stamps';
import { useOwnsOverlay } from '@renderer/features/stamps/overlay-owner';
import { isToolLocked, lockTool } from '@renderer/app/shell/tool-lock';
import { PlacementPanel } from './placement-controls';
import { anchorFromCentre, sizeFor } from './placement-geometry';
import { useLivePlacements, usePlacementStore, type LivePlacement } from './placement-store';
import { armSignature, disarmSignature, useSignatureArm } from './signature-arm';
import { placementHeight } from './signature-height';
import { pageAtClientPoint, useSignatureDrag, type SignatureDrag } from './signature-drag';
import { SignatureImportDialog } from './signature-import-dialog';
import { DragGhostLayer, ImportButton, SignatureLibraryView } from './signature-library-view';
import { SignatureOverlay, SIGNATURE_OVERLAY_ID } from './signature-overlay';
import { useDeleteSelectedPlacement } from './use-placement-keys';
import { useSignatureLibrary } from './use-signature-library';

/**
 * Placing a signature drops its CENTRE where the attorney pointed — measured at
 * the height the placement will actually take, which is the last one he set.
 */
function centredAnchor(signature: SignatureAsset, at: PdfPoint): PdfPoint {
  return anchorFromCentre(at, sizeFor(signature, placementHeight()));
}

type DropAt = (signature: SignatureAsset, page: number, at: PdfPoint) => void;

/** The click-catcher while a signature is armed, plus every live placement. */
function useSignatureOverlay(
  api: ReturnType<typeof useViewerApi>,
  armed: SignatureAsset | null,
  placements: readonly LivePlacement[],
  selectedId: string | null,
  drop: DropAt
): void {
  useOwnsOverlay(SIGNATURE_OVERLAY_ID);
  const overlay = useMemo<PageOverlayRenderer | null>(() => {
    if (armed === null && placements.length === 0) return null;
    return (context) => (
      <>
        {armed !== null && (
          <ClickSurface api={api} context={context} onPoint={(page, at) => drop(armed, page, at)} />
        )}
        <SignatureOverlay
          api={api}
          context={context}
          placements={placements}
          selectedId={selectedId}
        />
      </>
    );
  }, [api, armed, drop, placements, selectedId]);
  useMarkOverlay(api, SIGNATURE_OVERLAY_ID, overlay);
}

interface LibrarySlotProps {
  library: ReturnType<typeof useSignatureLibrary>;
  drag: SignatureDrag;
  armed: SignatureAsset | null;
  onArm(signature: SignatureAsset | null): void;
}

/** Double-click: arm it and keep it on, like a double-clicked Comment. */
function armAndKeep(signature: SignatureAsset): void {
  armSignature(signature);
  lockTool('signature');
}

/** The grid of saved signatures; a tile is armed by a click and kept on by a double-click. */
function LibrarySlot({ library, drag, armed, onArm }: LibrarySlotProps) {
  return (
    <SignatureLibraryView
      signatures={library.signatures}
      selectedId={armed?.id ?? null}
      busy={library.busy}
      drag={drag}
      onSelect={onArm}
      onKeep={armAndKeep}
      onRemove={(signature) => {
        // Removing the armed signature disarms it; it never places itself.
        if (armed?.id === signature.id) onArm(null);
        void library.remove(signature.id);
      }}
    />
  );
}

/**
 * Everything that places a signature on the page: the armed one, the live
 * placements, the click and the drag that drop one, and the overlay drawing them.
 */
function useSignaturePlacing(sessionId: string) {
  const api = useViewerApi();
  const placements = useLivePlacements(sessionId);
  const selectedId = usePlacementStore((state) => state.selectedId);
  const place = usePlacementStore((state) => state.place);
  const remove = usePlacementStore((state) => state.remove);
  const armed = useSignatureArm((state) => state.armed);

  useDeleteSelectedPlacement(selectedId, remove);
  // Closing the panel puts an armed signature away, as it always has.
  useEffect(() => disarmSignature, []);

  const drop = useCallback<DropAt>(
    (signature, page, at) => {
      place(sessionId, signature, page, centredAnchor(signature, at));
      // One signature per click, unless the attorney kept the tool on.
      if (!isToolLocked('signature')) disarmSignature();
    },
    [place, sessionId]
  );

  // A drop that missed every page is simply not a placement: the ghost goes
  // away and nothing lands, rather than a signature appearing somewhere the
  // attorney was not pointing.
  const drag = useSignatureDrag((signature, point) => {
    const target = pageAtClientPoint(api, point);
    if (target !== null) drop(signature, target.page, target.at);
  }, armSignature);

  useSignatureOverlay(api, armed, placements, selectedId, drop);
  return { armed, drag, placements, selectedId };
}

export function SignatureSection({ session }: StampSectionProps) {
  const library = useSignatureLibrary();
  const { armed, drag, placements, selectedId } = useSignaturePlacing(session.id);
  const [picked, setPicked] = useState<File | null>(null);

  // The grid, or the import dialog once a file has been chosen. Never both.
  if (picked !== null) {
    return (
      <SignatureImportDialog
        file={picked}
        busy={library.busy}
        onCancel={() => setPicked(null)}
        onImport={(cleaned) => {
          void library.importFile(picked, cleaned).then(() => setPicked(null));
        }}
      />
    );
  }

  // Import is the pane's main button only while the library is empty.
  const actions = (
    <PanelActions>
      <ImportButton
        busy={library.busy}
        first={library.signatures.length === 0}
        onPick={setPicked}
      />
    </PanelActions>
  );

  return (
    <PanelBody actions={actions}>
      <LibrarySlot library={library} drag={drag} armed={armed} onArm={armSignature} />
      {library.error !== null && <Problem message={library.error} />}

      {armed !== null && (
        <Hint>
          Now click the page where it should sit – or drag the tile straight onto the page.
        </Hint>
      )}

      <PlacementPanel placements={placements} selectedId={selectedId} />
      <DragGhostLayer drag={drag} />
    </PanelBody>
  );
}
