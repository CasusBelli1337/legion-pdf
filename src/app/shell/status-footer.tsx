/**
 * Status footer: mono 11px readout – filename, page count, zoom – then, in
 * ordinary sentence-case text, the line about what just happened, which carries an "Undo" for a few seconds
 * when what happened was a change to the document. A line too long for the
 * footer opens in full above it (`footer-message.tsx`). A receipt retires
 * itself after a while; an error stays until it is dismissed
 * (`footer-timing.ts`).
 */

import { useState } from 'react';
import { X } from 'lucide-react';
import type { DocumentSession } from '@shared/types';
import { useActiveSession, useAppStore, useScopedError, useScopedNotice } from '../store';
import { useLiveSignatureCount } from '../../features/signature/placement-store';
import { ConversionNotice } from '../../features/convert';
import { CopiesNotice } from '../../features/copies';
import { UndoLink, useUndoLive } from '../../features/undo';
import { useIsUnsaved } from './use-unsaved';
import { ArmedToolHint } from './armed-tool-hint';
import { FooterMessage, FooterStrip } from './footer-message';
import { shownMessage, type ShownMessage } from './footer-message-state';
import { LegionCredit } from './legion-credit';
import type { ReceiptHolds } from './footer-timing';
import { useCreditQuiet, useReceiptLifetime } from './use-footer-timing';
import { UpdateBadge } from '../../features/update';

function saveField(dirty: boolean, unplaced: number): string {
  if (unplaced > 0) {
    const label = unplaced === 1 ? '1 unplaced signature' : `${unplaced} unplaced signatures`;
    return `Unsaved changes – ${label}`;
  }
  return dirty ? 'Unsaved changes' : 'Saved';
}

function fieldsFor(
  session: DocumentSession | null,
  currentPage: number,
  zoom: number,
  unsaved: boolean,
  unplaced: number
): string[] {
  if (session === null) return ['No document'];
  return [
    session.fileName,
    `${currentPage} / ${session.pageCount}`,
    `${Math.round(zoom * 100)}%`,
    saveField(unsaved, unplaced),
  ];
}

/** The file name gives way first, so a long one never pushes the page and save state off the row. */
function Readout({ fields: [name = '', ...rest] }: { fields: readonly string[] }) {
  return (
    <span className="readout shrink-0 text-text-muted">
      <span className="inline-block max-w-[30vw] truncate align-bottom" title={name}>
        {name}
      </span>
      {rest.map((field) => ` · ${field}`).join('')}
    </span>
  );
}

interface OpenMessage {
  showing: ShownMessage | null;
  toggle(text: string): void;
  close(): void;
}

/** Which message is open in full. A new message closes the old one's strip by itself. */
function useOpenMessage(notice: string | null, error: string | null): OpenMessage {
  const [open, setOpen] = useState<string | null>(null);
  return {
    showing: shownMessage(open, notice, error),
    toggle: (text) => setOpen((current) => (current === text ? null : text)),
    close: () => setOpen(null),
  };
}

/** Always mounted, so a screen reader announces each new receipt or error. */
function LiveRegions({ notice, error }: { notice: string | null; error: string | null }) {
  return (
    <>
      <span className="sr-only" role="status">
        {notice ?? ''}
      </span>
      <span className="sr-only" role="alert">
        {error ?? ''}
      </span>
    </>
  );
}

const NOT_HELD: ReceiptHolds = { pointer: false, focus: false, open: false };

/**
 * The receipt and its Undo link, as one thing the pointer or keyboard can rest
 * on. Mounted only while there is a receipt, so a line that leaves the footer
 * under the pointer takes its hold with it.
 */
function useReceiptHolds(open: boolean) {
  const [holds, setHolds] = useState(NOT_HELD);
  const hold = (key: 'pointer' | 'focus', on: boolean) =>
    setHolds((now) => ({ ...now, [key]: on }));
  useReceiptLifetime({ ...holds, open }, useUndoLive());
  return {
    onMouseEnter: () => hold('pointer', true),
    onMouseLeave: () => hold('pointer', false),
    onFocus: () => hold('focus', true),
    onBlur: () => hold('focus', false),
  };
}

function DismissError() {
  return (
    <button
      type="button"
      onClick={() => useAppStore.getState().setError(null)}
      aria-label="Dismiss this message"
      title="Dismiss"
      className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-armory-interactive hover:text-text-primary"
    >
      <X size={12} aria-hidden />
    </button>
  );
}

interface LineProps {
  text: string;
  message: OpenMessage;
}

function ReceiptLine({ text, message }: LineProps) {
  const holds = useReceiptHolds(message.showing?.tone === 'notice');
  return (
    <span className="flex min-w-0 items-center gap-2" {...holds}>
      <FooterMessage
        text={text}
        tone="notice"
        expanded={message.showing?.text === text}
        onToggle={() => message.toggle(text)}
      />
      <UndoLink />
    </span>
  );
}

function ErrorLine({ text, message }: LineProps) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <FooterMessage
        text={text}
        tone="error"
        expanded={message.showing?.text === text}
        onToggle={() => message.toggle(text)}
      />
      <DismissError />
    </span>
  );
}

export function StatusFooter() {
  const session = useActiveSession();
  const currentPage = useAppStore((state) => state.currentPage);
  const zoom = useAppStore((state) => state.zoom);
  const busy = useAppStore((state) => state.busy);
  // Scoped, not raw: a receipt from one document must never be read as this
  // one's (F-6).
  const error = useScopedError();
  const notice = useScopedNotice();
  const unsaved = useIsUnsaved(session);
  const unplaced = useLiveSignatureCount(session?.id ?? null);
  const message = useOpenMessage(notice, error);
  const fields = fieldsFor(session, currentPage, zoom, unsaved, unplaced);
  const creditQuiet = useCreditQuiet(notice !== null || error !== null || busy !== null);

  return (
    <footer className="flex shrink-0 flex-col border-t border-armory-border bg-armory-surface">
      <ConversionNotice />
      <CopiesNotice />
      {message.showing !== null && <FooterStrip {...message.showing} onClose={message.close} />}
      <LiveRegions notice={notice} error={error} />
      <div className="flex h-7 items-center gap-2 px-3">
        <Readout fields={fields} />
        <ArmedToolHint />
        {notice !== null && <ReceiptLine text={notice} message={message} />}
        {error !== null && <ErrorLine text={error} message={message} />}
        <LegionCredit quiet={creditQuiet} />
        {/* Its place is kept while there is no update, so nothing slides when the triangle comes or goes. */}
        <span className="flex h-5 w-6 shrink-0 items-center justify-end">
          <UpdateBadge />
        </span>
      </div>
    </footer>
  );
}
