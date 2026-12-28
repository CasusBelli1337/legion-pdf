/**
 * Split view. Lives inside the dock panel rather than floating over the
 * document (UI golden rule 1), previews exactly what each new document will
 * contain, and refuses to send anything the parser cannot explain.
 */

import { BUTTON, HelpText, INPUT, PanelText, SPACE, TYPE } from '@renderer/components/panel';
import { useState } from 'react';
import type { DocumentSession } from '@shared/types';
import { describePart, parseRangeInput, type RangePart } from './range-input';
import { countOf } from '@shared/plural';

function SplitPreview({ parts, error }: { parts: RangePart[]; error: string | null }) {
  if (error !== null) return <HelpText tone="error">{error}</HelpText>;
  return (
    <ul className="flex flex-col gap-1">
      {parts.map((part, index) => (
        <li key={part.spec} className={TYPE.body}>
          Document {index + 1}: {describePart(part)}
        </li>
      ))}
    </ul>
  );
}

interface SplitViewProps {
  session: DocumentSession;
  busy: boolean;
  onCancel(): void;
  onSplit(ranges: string[]): void;
}

export function SplitView({ session, busy, onCancel, onSplit }: SplitViewProps) {
  const [input, setInput] = useState(`1-${session.pageCount}`);
  const [touched, setTouched] = useState(false);
  const parsed = parseRangeInput(input, session.pageCount);

  return (
    <div className={SPACE.panel}>
      <PanelText>
        Each range becomes its own document, opened in a new tab. This document is not changed.
      </PanelText>
      <label className={SPACE.field}>
        <span className={TYPE.label}>Page ranges</span>
        <input
          value={input}
          onChange={(event) => {
            setInput(event.target.value);
            setTouched(true);
          }}
          placeholder="1-30, 31-60"
          className={`${INPUT} font-mono`}
        />
      </label>

      <SplitPreview parts={parsed.parts} error={touched ? parsed.error : null} />

      <div className="flex gap-2">
        <button
          type="button"
          disabled={busy || parsed.error !== null}
          onClick={() => onSplit(parsed.parts.map((part) => part.spec))}
          className={`flex-1 ${BUTTON.primary}`}
        >
          Split into {countOf(parsed.parts.length, 'document')}
        </button>
        <button type="button" onClick={onCancel} className={BUTTON.secondary}>
          Cancel
        </button>
      </div>
    </div>
  );
}
