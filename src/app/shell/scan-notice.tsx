/**
 * What a tool that works on words says about a scan: there is no text behind
 * those pages, so here is what that means for this tool, and the button that
 * fixes it. Shown by Redact, the text tools and Centurion, the same way in each.
 */

import type { ReactNode } from 'react';
import { ScanText } from 'lucide-react';
import type { DocumentSession } from '@shared/types';
import { Button, Notice } from '@renderer/components/panel';
import {
  isWholeScan,
  pagesWithoutText,
  useTextCoverage,
  type TextCoverageState,
} from '@renderer/lib/use-text-coverage';
import { useAppStore } from '../store';
import { toolTitle } from '../tool-catalog';
import { scanNoticeText } from './scan-notice-text';

/** Which scans a notice speaks about: any, only a document that is all scan, or only one partly scanned. */
export type ScanScope = 'any' | 'whole' | 'part';

interface ScanNoticeViewProps {
  coverage: TextCoverageState;
  /** What this tool cannot do there, finishing "so …": "searching finds nothing on them". */
  effect: string;
  /** Another way round the scan, offered beside Recognize text (Redact: draw a box). */
  extra?: ReactNode;
  scope?: ScanScope;
}

function inScope(coverage: TextCoverageState, scope: ScanScope): boolean {
  if (scope === 'any') return true;
  return scope === 'whole' ? isWholeScan(coverage) : !isWholeScan(coverage);
}

/** The notice for a text check already in hand – for a panel that also acts on it. */
export function ScanNoticeView({ coverage, effect, extra, scope = 'any' }: ScanNoticeViewProps) {
  const missing = pagesWithoutText(coverage);
  if (missing === 0 || coverage === 'checking' || coverage === 'unknown') return null;
  if (!inScope(coverage, scope)) return null;
  const ocr = toolTitle('ocr');
  return (
    <Notice
      tone="warning"
      title={missing === coverage.total ? 'This document is a scan' : 'Some pages are scans'}
      action={
        <>
          {extra}
          <Button
            kind="secondary"
            icon={ScanText}
            onClick={() => useAppStore.getState().setActiveTool('ocr')}
          >
            {ocr}
          </Button>
        </>
      }
    >
      {scanNoticeText(missing, coverage.total, effect, ocr)}
    </Notice>
  );
}

interface ScanNoticeProps {
  session: DocumentSession;
  /** What this tool cannot do there, finishing "so …": "searching finds nothing on them". */
  effect: string;
}

export function ScanNotice({ session, effect }: ScanNoticeProps) {
  return <ScanNoticeView coverage={useTextCoverage(session)} effect={effect} />;
}
