/**
 * Remove hidden information, as one flow wherever it starts (All tools, the
 * Organize panel, the redaction report): look first, list what was found as a
 * checklist in the strip above the page (defaults ticked, so one click on
 * Remove does it), then make ONE scrub call – so one Undo takes all of it back.
 */

import { useAppStore } from '@renderer/app/store';
import type { HiddenInfoSummary } from '@shared/types';
import { STOPPED_NOTHING_CHANGED } from '@shared/progress';
import { askWithChecklist, CANCELLED, showInStrip } from './document-prompt';
import type { SpotGroup } from './document-prompt';
import {
  ALWAYS_REMOVED,
  CHECKLIST_HEADING,
  checklistLines,
  choiceFrom,
  couldNotCheckLines,
  keptByChoice,
  scrubOptionsFor,
} from './hidden-checklist';
import {
  changedPictureSpots,
  passagesChosen,
  uncheckedSpots,
  withoutPlacedLines,
} from './hidden-spots';
import { wasStopped, whileWorking } from './hidden-info-working';
import type { HiddenChoice } from './hidden-checklist';
import { pagesNow } from '@renderer/features/page-moves/pages-now';
import { clearedForLongJob, pageCountOf } from './long-job';
import { scrubReceipt } from './production-receipts';
import type { ScrubReceipt } from './production-receipts';
import { describeFailure } from '@renderer/lib/describe-error';

const REMOVE = 'remove';

async function inspect(docId: string): Promise<HiddenInfoSummary | null> {
  try {
    return await whileWorking(docId, 'Looking for hidden information', () =>
      window.librarius.ops.inspectHidden(docId)
    );
  } catch (error) {
    const store = useAppStore.getState();
    if (wasStopped(error)) store.setNotice(STOPPED_NOTHING_CHANGED);
    else store.setError(describeFailure('Could not look for hidden information:', error), docId);
    return null;
  }
}

interface Asked {
  choice: HiddenChoice;
  /** The check found nothing to put on the checklist. */
  nothingOffered: boolean;
}

/** The attorney's ticks, as the categories to remove. Null = cancelled. */
async function askHiddenChoice(docId: string): Promise<Asked | null> {
  const readOn = pagesNow(docId);
  const summary = await inspect(docId);
  if (summary === null) return null;
  // Nothing to tick and nothing to look at: there is no question to ask.
  if (summary.findings.length === 0 && summary.passages.length === 0) {
    return { choice: choiceFrom([], []), nothingOffered: true };
  }
  const answer = await askWithChecklist({
    docId,
    message: CHECKLIST_HEADING,
    details: [ALWAYS_REMOVED],
    checklist: checklistLines(summary),
    footnotes: couldNotCheckLines(summary),
    spots: uncheckedSpots(summary.passages, true),
    spotsReadOn: readOn,
    choices: [
      { id: REMOVE, label: 'Remove', variant: 'primary' },
      { id: CANCELLED, label: 'Cancel', variant: 'quiet' },
    ],
  });
  if (answer.choice !== REMOVE) return null;
  const choice = choiceFrom(summary.findings, answer.ticked);
  const removePassages = passagesChosen(summary.passages, answer.ticked);
  return {
    choice: { ...choice, removePassages },
    nothingOffered: summary.findings.length === 0 && removePassages.length === 0,
  };
}

interface Cleaned {
  receipt: ScrubReceipt;
  /** The sentence the attorney came for: what drawing the pages proved, or else what was removed. */
  conclusion: string;
  spots: SpotGroup[];
}

async function scrubForProduction(docId: string, asked: Asked): Promise<Cleaned> {
  const options = scrubOptionsFor(asked.choice);
  const { detail } = await whileWorking(docId, 'Removing hidden information', () =>
    window.librarius.ops.scrubMetadata(docId, options)
  );
  const receipt = scrubReceipt(detail, keptByChoice(asked.choice), asked.nothingOffered);
  const passages = detail.passages ?? [];
  return {
    receipt: { ...receipt, details: withoutPlacedLines(receipt.details, passages) },
    conclusion: detail.proof ?? receipt.conclusion,
    spots: [...changedPictureSpots(detail.forced), ...uncheckedSpots(passages)],
  };
}

/**
 * Ask, then run through the caller's runner (the footer's runDocumentOp, or
 * the Organize panel's own) so the busy line and the receipt land where the
 * caller shows them.
 */
export async function removeHiddenInformationFrom(
  docId: string,
  run: (work: () => Promise<string>) => unknown
): Promise<void> {
  // Before the look as well as the removal: on a big document both take a while.
  const job = 'Remove hidden information';
  if (!(await clearedForLongJob(docId, pageCountOf(docId), job))) return;
  const asked = await askHiddenChoice(docId);
  if (asked === null) return;
  let cleaned: Cleaned | null = null as Cleaned | null;
  const before = pagesNow(docId);
  await run(async () => {
    cleaned = await scrubForProduction(docId, asked);
    return cleaned.receipt.short;
  });
  // Shown once the runner has put the cleaned bytes in front: the strip
  // describes THAT document, and closes when it changes again (Undo).
  if (cleaned !== null) {
    const now = pagesNow(docId);
    // The spots are on the version the removal made, and on no later one.
    const isItsOwn = now.revision === (before.revision ?? 0) + 1;
    void showInStrip(
      docId,
      'Remove hidden information: what changed and what is still in the file.',
      cleaned.receipt.details,
      {
        spots: cleaned.spots,
        conclusion: cleaned.conclusion,
        spotsReadOn: isItsOwn ? now : undefined,
      }
    );
  }
}
