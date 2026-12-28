/**
 * The exit gate as a pure decision: a marked document asked to leave by any
 * door but Save (print, export, send for signature, copy pages out, split).
 * The dialog and the destruction are handed in, so every branch is tested
 * without a window – same shape as redact-consent.ts.
 */

import { countMarks } from '@shared/redaction-count';
import type { RedactionBox } from '@shared/types';

/** What the attorney chose at an exit. */
export type ExitChoice = 'apply' | 'leave' | 'cancel';

export interface ExitGateDeps {
  /** Marks pending on the document trying to leave. Empty means an ordinary exit. */
  marks: readonly RedactionBox[];
  ask(count: number, pages: number): Promise<ExitChoice>;
  /** Destroys the marks into a NEW tab. The document that asked to leave stays as it was. */
  applyFirst(): Promise<void>;
}

/**
 * True when the exit may go ahead with the document as it stands. "Apply
 * redactions first" answers FALSE on purpose: the redacted copy opens in its
 * own tab, and printing or sending the source afterwards would send exactly
 * the text that was just destroyed in the copy.
 */
export async function runExitGate(deps: ExitGateDeps): Promise<boolean> {
  if (deps.marks.length === 0) return true;
  const pages = new Set(deps.marks.map((mark) => mark.page)).size;
  const choice = await deps.ask(countMarks(deps.marks), pages);
  if (choice === 'leave') return true;
  if (choice === 'apply') await deps.applyFirst();
  return false;
}
