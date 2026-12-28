/**
 * "Export summary" in the Comments panel: the comments being shown – all of
 * them, or those the filter leaves – as a Word file or a PDF for the client or
 * co-counsel. While it is made the footer says so; afterwards the panel shows
 * where the file went with a way to open it, and the footer carries the same
 * receipt.
 */

import { BUTTON, LINK, TYPE, Working } from '@renderer/components/panel';
import { useState } from 'react';
import { FileDown } from 'lucide-react';
import type { CommentSummaryFormat } from '@shared/types';
import { commentCount } from './note-format';
import { exportCommentSummary } from './summary-export';

interface SummaryBarProps {
  docId: string;
  filter: string;
  /** Comments the panel is showing – what the summary will hold. */
  shown: number;
}

function whyDisabled(shown: number, filter: string): string | null {
  if (shown > 0) return null;
  return filter.trim() === ''
    ? 'There are no comments to summarize yet.'
    : 'No comments match the filter.';
}

function SavedLine({ path }: { path: string }) {
  return (
    <p className={`flex items-start gap-1.5 ${TYPE.help}`}>
      <span className="min-w-0 grow break-all">Saved to {path}</span>
      <button
        type="button"
        className={`shrink-0 ${LINK}`}
        onClick={() => void window.librarius.app.openPath(path)}
      >
        Open
      </button>
    </p>
  );
}

export function SummaryBar({ docId, filter, shown }: SummaryBarProps) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const blocked = whyDisabled(shown, filter);

  const run = (format: CommentSummaryFormat): void => {
    setBusy(true);
    setSaved(null);
    void exportCommentSummary({ docId, format, filter, rows: shown }).then((outcome) => {
      setBusy(false);
      if (outcome.kind === 'saved') setSaved(outcome.path);
    });
  };
  const button = (format: CommentSummaryFormat, label: string) => (
    <button
      type="button"
      className={BUTTON.secondary}
      disabled={busy || blocked !== null}
      title={blocked ?? `Save the ${commentCount(shown)} shown as a ${label} table`}
      onClick={() => run(format)}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col gap-2 border-b border-armory-border px-4 py-2.5">
      <div className="flex items-center gap-1.5">
        <FileDown size={14} aria-hidden className="text-text-muted" />
        <span className={`grow ${TYPE.item}`}>Export summary</span>
        {button('docx', 'Word')}
        {button('pdf', 'PDF')}
      </div>
      {busy && <Working phase="Making the summary…" percent={null} />}
      {saved !== null && <SavedLine path={saved} />}
    </div>
  );
}
