/**
 * The footer's "what just happened" line, readable in full. A receipt longer
 * than the footer is cut with an ellipsis, so the line is a button: its
 * tooltip holds the whole text, and a click opens it in a strip just above the
 * footer. The strip is part of the layout – it pushes the page up a line, it
 * never covers it – and it closes with its button, Esc, or another click.
 */

import { useEffect } from 'react';
import { X } from 'lucide-react';
import { isTypingTarget } from './armed-tool';
import type { MessageTone } from './footer-message-state';

const STRIP_ID = 'footer-message-strip';

const TONE_CLASS: Record<MessageTone, string> = {
  notice: 'text-text-secondary',
  error: 'text-danger',
};

interface FooterMessageProps {
  text: string;
  tone: MessageTone;
  expanded: boolean;
  onToggle(): void;
}

export function FooterMessage({ text, tone, expanded, onToggle }: FooterMessageProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={`${text}\n\nClick to ${expanded ? 'close' : 'read'} the whole message.`}
      aria-expanded={expanded}
      aria-controls={expanded ? STRIP_ID : undefined}
      className={`min-w-0 truncate rounded-sm border-l border-armory-border pl-2 text-left text-xs hover:underline ${TONE_CLASS[tone]}`}
    >
      {text}
    </button>
  );
}

interface FooterStripProps {
  text: string;
  tone: MessageTone;
  onClose(): void;
}

/** Back to the line that opened the strip, so the keyboard is not dropped on the page. */
function closeAndReturn(onClose: () => void): void {
  document.querySelector<HTMLElement>(`[aria-controls="${STRIP_ID}"]`)?.focus();
  onClose();
}

export function FooterStrip({ text, tone, onClose }: FooterStripProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || isTypingTarget(event.target)) return;
      closeAndReturn(onClose);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      id={STRIP_ID}
      className="flex items-start gap-2 border-b border-armory-border bg-armory-elevated px-3 py-1.5"
    >
      <p className={`min-w-0 flex-1 text-xs break-words whitespace-pre-wrap ${TONE_CLASS[tone]}`}>
        {text}
      </p>
      <button
        type="button"
        onClick={() => closeAndReturn(onClose)}
        aria-label="Close the full message"
        title="Close"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-armory-interactive hover:text-text-primary"
      >
        <X size={12} aria-hidden />
      </button>
    </div>
  );
}
