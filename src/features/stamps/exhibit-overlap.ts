/**
 * Before an exhibit stamp goes on: is there text where it would land? A second
 * stamp in the same corner used to print straight over the first, and a court
 * got "EXHIBIT A" and "EXHIBIT B" on top of each other. Read from the page's own
 * text, so a stamp put on last week, a Bates number or a footer all count.
 */

import type { DocumentSession, ExhibitPosition } from '@shared/types';
import { isUnderMark } from '@shared/unseen-text';
import { acquireDocument, releaseDocument } from '@renderer/components/viewer';
import { CANCELLED, askInStrip } from '@renderer/features/organize/document-prompt';
import { marksOf, useRedactionStore } from '@renderer/features/redact/redaction-store';
import type { ExhibitForm } from './exhibit-form';

export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A run of words as pdf.js gives it. */
export interface TextRun {
  str: string;
  width: number;
  height: number;
  transform: readonly number[];
}

type Six = readonly number[];

/** Helvetica Bold's capitals as a share of the size, and the box around a bordered label. */
const CAP_HEIGHT = 0.72;
const BORDER_PADDING = 8;

/** Where a stamp this size lands on the page as displayed, from its top left. */
export function stampArea(
  position: ExhibitPosition,
  page: { width: number; height: number },
  size: { width: number; height: number },
  margin: number
): Area {
  const across: Record<string, number> = {
    left: margin,
    center: (page.width - size.width) / 2,
    right: page.width - margin - size.width,
  };
  const [edge = 'bottom', side = 'right'] = position.split('-');
  const top = edge === 'top' ? margin : page.height - margin - size.height;
  return { left: across[side] ?? margin, top, ...size };
}

function onScreen(matrix: Six, x: number, y: number): { x: number; y: number } {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix;
  return { x: a * x + c * y + e, y: b * x + d * y + f };
}

/** The run's upright box on the page as displayed; `viewport` turns the page the way it is shown. */
function runArea(run: TextRun, viewport: Six): Area {
  const [a = 1, b = 0, , , e = 0, f = 0] = run.transform;
  const length = Math.hypot(a, b) || 1;
  const [ux, uy] = [a / length, b / length];
  const corners = [
    [0, 0],
    [run.width, 0],
    [0, run.height],
    [run.width, run.height],
  ].map(([along = 0, up = 0]) =>
    onScreen(viewport, e + ux * along - uy * up, f + uy * along + ux * up)
  );
  const xs = corners.map((corner) => corner.x);
  const ys = corners.map((corner) => corner.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

function crosses(a: Area, b: Area): boolean {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

/** The runs already in `area`, in the page's own order. */
export function runsIn(area: Area, runs: readonly TextRun[], viewport: Six): TextRun[] {
  return runs.filter((run) => run.str.trim() !== '' && crosses(runArea(run, viewport), area));
}

/** What the notice may quote of them: nothing that stands under a redaction mark not yet applied. */
function quoted(docId: string, page: number, runs: readonly TextRun[]): string {
  const marks = marksOf(useRedactionStore.getState(), docId)
    .filter((mark) => mark.page === page)
    .map(({ rect }) => rect);
  return runs
    .filter((run) => !isUnderMark(run, marks))
    .map((run) => run.str.trim())
    .join(' ');
}

const LONGEST = 40;

export function overlapMessage(page: number, words: string): string {
  if (words === '') {
    return `Page ${page} already has text where this stamp goes, so the two would print over each other.`;
  }
  const shown = words.length > LONGEST ? `${words.slice(0, LONGEST).trimEnd()}…` : words;
  return `Page ${page} already has “${shown}” where this stamp goes, so the two would print over each other.`;
}

function labelSize(form: ExhibitForm): { width: number; height: number } {
  const context = new OffscreenCanvas(1, 1).getContext('2d');
  if (context !== null) context.font = `bold ${form.fontSize}px Helvetica, Arial, sans-serif`;
  const label = form.label.trim();
  const width = context?.measureText(label).width ?? label.length * form.fontSize * 0.65;
  const around = form.bordered ? 2 * BORDER_PADDING : 0;
  return { width: width + around, height: form.fontSize * CAP_HEIGHT + around };
}

/** The first page that already has words where the stamp would land, or null. */
async function firstOverlap(
  { bytes }: Pick<DocumentSession, 'bytes'>,
  form: ExhibitForm,
  pages: readonly number[]
): Promise<{ page: number; runs: TextRun[] } | null> {
  const size = labelSize(form);
  const document = await acquireDocument(bytes);
  try {
    for (const page of pages) {
      const proxy = await document.getPage(page);
      const viewport = proxy.getViewport({ scale: 1 });
      const { items } = await proxy.getTextContent();
      const runs = items.filter((item) => 'str' in item);
      const area = stampArea(form.position, viewport, size, form.margin);
      const inTheWay = runsIn(area, runs, viewport.transform);
      if (inTheWay.length > 0) return { page, runs: inTheWay };
    }
    return null;
  } finally {
    releaseDocument(bytes);
  }
}

const ANYWAY = 'anyway';

/** True to stamp: at once when the place is empty, else when the attorney says so. */
export async function clearedToStamp(
  session: Pick<DocumentSession, 'id' | 'bytes'>,
  form: ExhibitForm,
  pages: readonly number[]
): Promise<boolean> {
  // A page that cannot be read cannot be warned about; the stamp itself says what is wrong.
  const found = await firstOverlap(session, form, pages).catch(() => null);
  if (found === null) return true;
  const choice = await askInStrip({
    docId: session.id,
    message: overlapMessage(found.page, quoted(session.id, found.page, found.runs)),
    details: ['To keep both readable, cancel and choose another position or page.'],
    choices: [
      { id: CANCELLED, label: 'Cancel', variant: 'primary' },
      { id: ANYWAY, label: 'Stamp anyway', variant: 'quiet' },
    ],
  });
  return choice === ANYWAY;
}
