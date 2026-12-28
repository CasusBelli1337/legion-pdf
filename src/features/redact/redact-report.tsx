/**
 * The redaction report the panel shows once a run is verified: what was
 * destroyed, each term's real remaining count, what happened to comments and
 * hidden information, where the redacted copy is – and a way to keep it.
 *
 * The terms are shown here on screen. The SAVED report leaves them out unless
 * the attorney ticks the box, because a list of redacted names is itself a
 * sensitive document.
 */

import { useState } from 'react';
import { AlertTriangle, Check, Info } from 'lucide-react';
import type { RedactVerifyResult } from '@shared/types';
import { useAppStore } from '@renderer/app/store';
import { removeHiddenInformationFrom } from '@renderer/features/organize/hidden-info';
import { runDocumentOp } from '@renderer/features/stamps/use-stamp-runner';
import { proofText } from './redact-messages';
import { ActionButton, CheckboxRow, StatusLine } from './redact-panel-views';
import {
  INCLUDE_TERMS_LABEL,
  REPORT_HEADING,
  REPORT_NOT_SAVED,
  REPORT_PRIVACY_NOTE,
  reportLines,
  reportSavedText,
  SAVE_REPORT_LABEL,
  TERMS_INCLUDED_WARNING,
} from './report-text';
import type { ReportLine } from './report-text';
import { describeFailure } from '@renderer/lib/describe-error';

const TONE = {
  ok: { icon: Check, className: 'text-success' },
  warn: { icon: AlertTriangle, className: 'text-warning' },
  info: { icon: Info, className: 'text-text-muted' },
} as const;

function Line({ line }: { line: ReportLine }) {
  const { icon: Icon, className } = TONE[line.tone];
  return (
    <li className="flex items-start gap-2">
      <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${className}`} aria-hidden="true" />
      <span className="min-w-0 text-ui leading-relaxed break-words text-text-primary">
        {line.text}
      </span>
    </li>
  );
}

interface ReportProps {
  receipt: RedactVerifyResult;
  resultDocId: string | null;
  sourceDocId: string | null;
}

function useSession(docId: string | null) {
  return useAppStore((state) => state.sessions.find((item) => item.id === docId) ?? null);
}

function SaveReport({ receipt, resultDocId, sourceDocId }: ReportProps) {
  const source = useSession(sourceDocId);
  const [includeTerms, setIncludeTerms] = useState(false);
  const [saving, setSaving] = useState(false);
  const [outcome, setOutcome] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    if (resultDocId === null) return;
    setSaving(true);
    setOutcome(null);
    try {
      const saved = await window.librarius.redact.saveReport({
        docId: resultDocId,
        sourceFileName: source?.fileName ?? 'the original document',
        receipt,
        includeTerms,
      });
      setOutcome(saved === null ? REPORT_NOT_SAVED : reportSavedText(saved.filePath));
    } catch (error) {
      setOutcome(describeFailure('The report could not be saved:', error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-2 border-t border-armory-border pt-3">
      <CheckboxRow
        label={INCLUDE_TERMS_LABEL}
        hint={includeTerms ? TERMS_INCLUDED_WARNING : REPORT_PRIVACY_NOTE}
        checked={includeTerms}
        disabled={saving}
        onChange={setIncludeTerms}
      />
      <ActionButton
        label={saving ? 'Saving the report' : SAVE_REPORT_LABEL}
        variant="quiet"
        disabled={saving || resultDocId === null}
        onClick={() => void save()}
      />
      {outcome !== null && (
        <p className="text-xs leading-relaxed break-words text-text-secondary">{outcome}</p>
      )}
    </div>
  );
}

export function RedactionReport({ receipt, resultDocId, sourceDocId }: ReportProps) {
  const redacted = useSession(resultDocId);
  const location =
    redacted === null ? null : { fileName: redacted.fileName, filePath: redacted.filePath };
  const lines = reportLines(receipt, location);

  return (
    <div className="flex flex-col gap-3 rounded-md border border-armory-border bg-armory-elevated p-3">
      <StatusLine label={REPORT_HEADING} tone="done" />
      <ul className="flex flex-col gap-1.5">
        {lines.map((line) => (
          <Line key={line.text} line={line} />
        ))}
      </ul>
      <p className="text-xs leading-relaxed text-text-muted">{proofText(receipt)}</p>
      {redacted !== null && (
        <ActionButton
          label="Remove hidden information"
          variant="quiet"
          onClick={() =>
            void removeHiddenInformationFrom(redacted.id, (work) =>
              runDocumentOp(redacted.id, 'Removing hidden information', work)
            )
          }
        />
      )}
      <SaveReport receipt={receipt} resultDocId={resultDocId} sourceDocId={sourceDocId} />
    </div>
  );
}
