/**
 * Editing a paragraph where it sits. The dashed frame is the paragraph's own
 * box; the typing surface lies over it in the document's face at the
 * document's leading, so the words on screen are the words that will be in
 * the file. The note beside it says which font the edit will land in and warns
 * before anything is committed.
 */

import { keyLabel } from '@shared/platform';
import { useRef, useState, type ReactNode } from 'react';
import type { ClientPoint, PageOverlayContext } from '@renderer/components/viewer';
import type { PdfPoint, PdfRect, TextEditBlock } from '@shared/types';
import { blockEditorLayout, screenFontFor, type BlockEditorLayout } from './block-editor-layout';
import type { EditNote } from './edit-notes';
import { decideKey } from './editor-state';
import { fontBoxFor, lineWidthsPx } from './measure-font';
import { TypingSurface } from './typing-surface';
import type { BlockPhase } from './use-block-editing';
import { useNoteSpot } from './use-note-spot';

const NOTE_TONE: Record<EditNote['kind'], string> = {
  info: 'text-text-secondary',
  warn: 'text-status-maintenance',
  error: 'text-danger',
};

function NoteCard({ note, phase }: { note: EditNote | null; phase: BlockPhase }) {
  return (
    <div className="pointer-events-auto flex max-w-[28rem] flex-col gap-1 rounded-md border border-armory-border bg-armory-elevated p-1.5 shadow-glow-sm">
      {note !== null && (
        <p className={`text-[11px] leading-snug ${NOTE_TONE[note.kind]}`}>{note.text}</p>
      )}
      <p className="text-[11px] leading-snug text-text-muted">
        {phase === 'saving'
          ? 'Replacing the text…'
          : `${keyLabel('Ctrl+Enter')} to apply the change. Esc to leave the text as it was.`}
      </p>
    </div>
  );
}

/**
 * The paragraph's box: covered in paper white so the words being replaced do
 * not show through the words replacing them, outlined, and captioned where
 * the caption covers no other words (`noteSpot`). White is the paper, not a
 * theme colour — the same choice the page thumbnails make.
 */
function Frame({
  layout,
  context,
  others,
  children,
}: {
  layout: BlockEditorLayout;
  context: PageOverlayContext;
  others: readonly PdfRect[];
  children: ReactNode;
}) {
  const { frame } = layout;
  const noteRef = useRef<HTMLDivElement>(null);
  const page = { width: context.rect.width, height: context.rect.height };
  const boxes = others.map((rect) => context.toLocalBox(rect));
  const spot = useNoteSpot(noteRef, frame, boxes, page);
  return (
    <>
      <div
        className="absolute rounded-xs bg-white outline outline-1 outline-dashed outline-brand-400/80"
        style={{
          left: `${frame.left}px`,
          top: `${frame.top}px`,
          width: `${frame.width}px`,
          height: `${frame.height}px`,
        }}
      />
      <div
        ref={noteRef}
        data-edit-note
        className="absolute w-max max-w-[28rem]"
        style={{
          left: `${spot.left}px`,
          top: `${spot.top}px`,
          maxWidth: spot.width === undefined ? undefined : `${spot.width}px`,
        }}
      >
        {children}
      </div>
    </>
  );
}

export interface BlockEditorProps {
  context: PageOverlayContext;
  block: TextEditBlock;
  text: string;
  phase: BlockPhase;
  note: EditNote | null;
  /** Where the attorney clicked to open the paragraph, in PDF user space. */
  caretAt: PdfPoint | null;
  /** The page's other paragraphs, in PDF user space: the note must not cover them. */
  others?: readonly PdfRect[];
  onText(text: string): void;
  onCommit(): void;
  onCancel(): void;
}

/** A point on the page as the viewport sees it, for asking the browser about it. */
function toClient(context: PageOverlayContext, point: PdfPoint | null): ClientPoint | null {
  if (point === null) return null;
  const local = context.toLocalBox({ x: point.x, y: point.y, width: 0, height: 0 });
  return { x: context.rect.left + local.left, y: context.rect.top + local.top };
}

/**
 * What is in the box right now. Kept HERE, beside the textarea, and only
 * reported upwards: the paragraph's state lives with the text tools outside the
 * page, and a value that goes up there and comes back a render later makes the
 * browser throw the cursor to the end of the text after every keystroke —
 * which is not editing, it is appending.
 */
function useTypedText(seed: string, report: (text: string) => void) {
  const [typed, setTyped] = useState(seed);
  const type = (text: string): void => {
    setTyped(text);
    report(text);
  };
  return [typed, type] as const;
}

function Editor(props: BlockEditorProps) {
  const { context, block, text, phase, note, caretAt, onText, onCommit, onCancel } = props;
  const others = props.others ?? [];
  const rootRef = useRef<HTMLDivElement>(null);
  const [grown, setGrown] = useState(0);
  const [typed, type] = useTypedText(text, onText);
  const font = screenFontFor(block);
  const lines = block.lines.map((line) => line.text);
  const widths = lineWidthsPx(font, block.font.sizePt * context.scale, lines);
  const layout = blockEditorLayout(block, context, fontBoxFor(font), grown, widths);
  const { sizePt: fontSize, colorHex: color } = block.font;

  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0">
      <Frame layout={layout} context={context} others={others}>
        <NoteCard note={note} phase={phase} />
      </Frame>
      <TypingSurface
        layout={layout}
        draft={{ text: typed, fontSize, color, font, underline: false }}
        page={block.page}
        readOnly={phase === 'saving'}
        extraStyle={layout.style}
        caretAt={toClient(context, caretAt)}
        onText={type}
        onGrow={setGrown}
        onKey={(event) => {
          const intent = decideKey(event);
          if (intent === 'type') return;
          event.preventDefault();
          if (intent === 'cancel') onCancel();
          else onCommit();
        }}
        onLeave={(next) => {
          if (next instanceof Node && rootRef.current?.contains(next) === true) return;
          // Another paragraph's outline was clicked: that click writes this one and opens the next.
          if (next instanceof HTMLElement && next.dataset['editOutline'] !== undefined) return;
          onCommit();
        }}
      />
    </div>
  );
}

/** Keyed by the paragraph, so opening another one starts from ITS words. */
export function BlockEditor(props: BlockEditorProps) {
  const { page, rect } = props.block;
  return <Editor key={`${page}:${rect.x}:${rect.y}:${rect.width}`} {...props} />;
}
