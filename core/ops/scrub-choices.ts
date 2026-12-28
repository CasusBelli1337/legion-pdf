/**
 * The checklist's ticked lines, carried out. Each category has one remover;
 * each run says what it took, with a count, in the receipt's words. Layers go
 * before text: text on a switched-off layer is removed with its layer, not
 * mistaken for text that is merely hard to see.
 */

import type { PDFDocument } from 'pdf-lib';
import type { HiddenCategory } from '@shared/types';
import { stripAttachments } from './attachments';
import { clearActiveContent } from './scrub-carriers';
import { removeComments } from './scrub-comments';
import { removeHiddenFields } from './scrub-fields';
import { LAYER_CATEGORIES, removeLayersOrSay } from './scrub-layers-choice';
import {
  removeAltText,
  removeBookmarks,
  removeLinkAddresses,
  removePageLabels,
  removeUnusedDestinations,
} from './scrub-structure-items';
import { UNSEEABLE_LEVELS } from './scrub-render-pixels';
import { renderTest } from './scrub-render-test';
import { proofLines } from './scrub-text-receipt';
import { removeHiddenTextProved, type HiddenCheck } from './scrub-text';
import { removeTemplates } from './scrub-templates';

type Remover = (document: PDFDocument, unchecked: string[]) => number | Promise<number>;

/** In the order they run. Labels are the receipt's words. Layers run between the two halves. */
const BEFORE_LAYERS: readonly [HiddenCategory, string, Remover][] = [
  ['comments', 'Comments and markup', removeComments],
  ['attachments', 'Attached files', stripAttachments],
  ['scripts', 'Scripts and automatic actions', clearActiveContent],
];

const AFTER_LAYERS: readonly [HiddenCategory, string, Remover][] = [
  ['hidden-fields', 'Form fields nobody can see, with their values', removeHiddenFields],
  ['page-templates', 'Hidden page templates', removeTemplates],
  ['page-labels', 'Page labels', removePageLabels],
  ['bookmarks', 'Bookmarks', removeBookmarks],
  ['alt-text', 'Accessibility descriptions', removeAltText],
  ['link-addresses', 'Links to web addresses and files', removeLinkAddresses],
  // After bookmarks and links: a place only they used is unused once they go.
  ['unused-destinations', 'Named places nothing links to', removeUnusedDestinations],
];

const TEXT_LABELS = {
  hiddenText: 'Text nobody can see',
  outsidePage: 'Content outside the visible page',
  ocrText: 'Searchable text of scanned pages',
} as const;

/** UNSEEABLE_LEVELS in words: what "too faint" was measured as. */
export const FAINT_LABEL = `Text too faint to see – within ${UNSEEABLE_LEVELS} of 255 brightness levels of what is behind it`;

function counted(label: string, count: number): string[] {
  return count > 0 ? [`${label} (${count})`] : [];
}

interface TextRemoval {
  cleared: string[];
  unchecked: string[];
  proof: string | null;
}

/**
 * Text goes after the layers, whose removal rewrites pages: those pages are
 * drawn again first, so what is removed is what drawing confirmed on the page
 * as it now is.
 */
async function removeText(
  document: PDFDocument,
  chosen: ReadonlySet<HiddenCategory>,
  check: HiddenCheck | undefined
): Promise<TextRemoval> {
  const which = {
    hiddenText: chosen.has('hidden-text'),
    outsidePage: chosen.has('outside-page'),
    ocrText: chosen.has('ocr-text'),
  };
  if (!which.hiddenText && !which.outsidePage && !which.ocrText) {
    return { cleared: [], unchecked: [], proof: null };
  }
  if (check?.run !== undefined) await renderTest(document, check.book, check.run, check.scope);
  const outcome = await removeHiddenTextProved(document, which, check);
  // Text too faint to see is counted apart: the attorney is told the kind, not only the number.
  const removed = { ...outcome.removed, hiddenText: outcome.removed.hiddenText - outcome.faint };
  const cleared = [
    ...(Object.keys(TEXT_LABELS) as (keyof typeof TEXT_LABELS)[]).flatMap((key) =>
      counted(TEXT_LABELS[key], removed[key])
    ),
    ...counted(FAINT_LABEL, outcome.faint),
  ];
  // A caller that never asked for the pages to be drawn is promised nothing about it.
  if (check === undefined) return { cleared, unchecked: [], proof: null };
  return { cleared, ...proofLines(outcome, check.run !== undefined) };
}

/** Runs every chosen remover; returns the receipt lines for what went. */
export async function removeChosen(
  document: PDFDocument,
  chosen: ReadonlySet<HiddenCategory>,
  check?: HiddenCheck
): Promise<{
  cleared: string[];
  unchecked: string[];
  comments: number;
  attachments: number;
  proof: string | null;
}> {
  const cleared: string[] = [];
  const unchecked: string[] = [];
  const counts = new Map<HiddenCategory, number>();
  let proof: string | null = null;
  const takeText = async (): Promise<void> => {
    const text = await removeText(document, chosen, check);
    cleared.push(...text.cleared);
    unchecked.push(...text.unchecked);
    proof = text.proof;
  };
  const run = async (removers: typeof BEFORE_LAYERS): Promise<void> => {
    for (const [category, label, remover] of removers) {
      if (!chosen.has(category)) continue;
      const count = await remover(document, unchecked);
      counts.set(category, count);
      cleared.push(...counted(label, count));
    }
  };
  await run(BEFORE_LAYERS);
  if (LAYER_CATEGORIES.some(([category]) => chosen.has(category))) {
    cleared.push(...(await removeLayersOrSay(document, chosen, unchecked, check?.run)));
  }
  await takeText();
  await run(AFTER_LAYERS);
  return {
    cleared,
    unchecked,
    proof,
    comments: counts.get('comments') ?? 0,
    attachments: counts.get('attachments') ?? 0,
  };
}
