/**
 * What the text tools draw over one page: the capture sheet, the box being
 * dragged, the box that was dragged, the dashed outlines of what Edit text can
 * open, and — once a box is drawn or a paragraph is clicked — the editor itself.
 *
 * The capture sheet and the editor are never mounted together. While the
 * attorney is typing, the page belongs to the textarea; a transparent sheet
 * over the top would swallow every click meant for it.
 */

import type { PageOverlayContext, ViewerApi } from '@renderer/components/viewer';
import type { PdfRect, TextBoxOptions } from '@shared/types';
import {
  BlockEditor,
  EditOutlineLayer,
  InPlaceEditor,
  type TextDraft,
} from '@renderer/features/text';
import type { SampledFont } from '@renderer/features/text';
import { RectMark } from './mark-preview';
import { PlacementSurface } from './placement-surface';
import type { TextEditing } from './text-actions';
import { rectBetween } from './use-placement';

const DRAG_STYLE = 'bg-brand-400/20 outline outline-1 outline-dashed outline-brand-300';
const COVER_STYLE = 'bg-white/80 outline outline-1 outline-dashed outline-brand-400';

interface TextOverlayProps {
  api: ViewerApi | null;
  context: PageOverlayContext;
  editing: TextEditing;
}

/** The marks that belong to THIS page, so the overlay itself stays simple. */
function marksFor(editing: TextEditing, page: number) {
  const { drag, rect } = editing.placement;
  const covering = editing.tool === 'cover' && rect !== null && rect.page === page;
  return {
    live: drag !== null && drag.page === page ? rectBetween(drag.from, drag.to) : null,
    cover: covering ? rect.rect : null,
  };
}

function editorFor(editing: TextEditing, page: number): PdfRect | null {
  const open = editing.editing;
  return open !== null && open.page === page ? open.rect : null;
}

export function TextOverlay({ api, context, editing }: TextOverlayProps) {
  const typing = editorFor(editing, context.page);
  const { blockEditing } = editing;

  if (blockEditing.block !== null && blockEditing.block.page === context.page) {
    return (
      <>
        <OtherParagraphs api={api} context={context} editing={editing} />
        <BlockEditor
          context={context}
          block={blockEditing.block}
          text={blockEditing.text}
          phase={blockEditing.phase}
          note={blockEditing.note}
          caretAt={blockEditing.clicked}
          others={editing.outlines.of(context.page)?.blocks.map((block) => block.rect) ?? []}
          onText={blockEditing.setText}
          onCommit={() => void blockEditing.commit()}
          onCancel={blockEditing.cancel}
        />
      </>
    );
  }

  if (typing !== null && api !== null) {
    return (
      <InPlaceEditor
        context={context}
        rect={typing}
        seed={editing.seed}
        clientToPdf={(point) => api.clientToPdf(context.page, point)}
        onCommit={(options: TextBoxOptions, draft: TextDraft) => editing.commit(options, draft)}
        onCancel={editing.cancel}
        onSampleFont={(): Promise<SampledFont | null> => editing.sampleFont(context.page, typing)}
      />
    );
  }

  return <ArmedLayer api={api} context={context} editing={editing} />;
}

/**
 * The outlines of the paragraphs that are NOT open, while one is. Clicking one
 * writes the open paragraph into the document and then opens the one clicked —
 * the way moving from one text box to the next works everywhere else. A refused
 * edit keeps the first paragraph open, with its reason, and opens nothing.
 */
function OtherParagraphs({ api, context, editing }: TextOverlayProps) {
  const { blockEditing } = editing;
  if (editing.tool !== 'edit') return null;
  return (
    <EditOutlineLayer
      context={context}
      outlines={editing.outlines}
      open={blockEditing.block?.page === context.page ? blockEditing.block.rect : null}
      onOpen={(page, at, clicked) => {
        const cursor = api?.clientToPdf(page, clicked) ?? undefined;
        void blockEditing.commit().then((landed) => {
          if (landed) void blockEditing.open(page, at, cursor);
        });
      }}
    />
  );
}

/** A tool armed and nothing open yet: the capture sheet, the drag, the outlines. */
function ArmedLayer({ api, context, editing }: TextOverlayProps) {
  const { live, cover } = marksFor(editing, context.page);
  return (
    <>
      <PlacementSurface
        api={api}
        context={context}
        mode={editing.mode}
        placement={editing.placement}
      />
      {editing.tool === 'edit' && editing.mode !== 'off' && (
        <EditOutlineLayer
          context={context}
          outlines={editing.outlines}
          onOpen={(page, at, clicked) =>
            void editing.blockEditing.open(page, at, api?.clientToPdf(page, clicked) ?? undefined)
          }
        />
      )}
      {/* A paragraph is open on another page: this page's paragraphs can still be clicked. */}
      {editing.blockEditing.block !== null && (
        <OtherParagraphs api={api} context={context} editing={editing} />
      )}
      {live !== null && <RectMark context={context} rect={live} className={DRAG_STYLE} />}
      {cover !== null && <RectMark context={context} rect={cover} className={COVER_STYLE} />}
    </>
  );
}
