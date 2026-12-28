/**
 * The question box: one box that grows with the question, with the tools switch
 * and the send button inside it. Enter sends, Shift+Enter starts a new line.
 */

import { useState } from 'react';
import { ArrowUp, Wrench } from 'lucide-react';
import { tipProps } from '@renderer/app/shortcuts';
import { isCommandKey, isPlainKey } from '@renderer/lib/keys';

const KEYS_HINT = 'Enter sends. Shift+Enter starts a new line.';

const ROUND_BUTTON =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-150';

interface ComposerProps {
  /** An answer is on its way. The next question can be typed, not sent. */
  busy: boolean;
  toolsEnabled: boolean;
  onToolsChange(enabled: boolean): void;
  onSend(question: string): void;
}

function ToolsToggle(props: { enabled: boolean; onChange(enabled: boolean): void }) {
  const tip = props.enabled
    ? 'Centurion can act on this document. It asks first, every time.'
    : 'Centurion can only answer questions. Click to let it act on this document; it asks first, every time.';
  return (
    <button
      type="button"
      aria-pressed={props.enabled}
      aria-label="Let Centurion act on this document"
      {...tipProps(tip)}
      onClick={() => props.onChange(!props.enabled)}
      className={`${ROUND_BUTTON} hover:bg-armory-interactive ${
        props.enabled ? 'bg-armory-interactive text-brand-400' : 'text-text-muted'
      }`}
    >
      <Wrench size={14} aria-hidden />
    </button>
  );
}

export function Composer(props: ComposerProps) {
  const [question, setQuestion] = useState('');
  const canSend = !props.busy && question.trim() !== '';

  function send(): void {
    if (!canSend) return;
    props.onSend(question.trim());
    setQuestion('');
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>): void {
    // Not Enter that picks a word in an input method, nor Shift+Enter, which starts a new line.
    if (!isPlainKey(event, 'Enter') && !isCommandKey(event, 'Enter')) return;
    event.preventDefault();
    send();
  }

  return (
    <div className="shrink-0 px-3 pb-3 pt-1">
      <div className="flex items-end gap-1 rounded-xl border border-armory-border-strong bg-armory-base p-1 focus-within:border-armory-focus">
        <ToolsToggle enabled={props.toolsEnabled} onChange={props.onToolsChange} />
        <textarea
          rows={1}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Ask, then press Enter"
          title={KEYS_HINT}
          aria-label="Ask about this document"
          aria-description={KEYS_HINT}
          className="field-sizing-content max-h-42 min-w-0 flex-1 resize-none bg-transparent px-1 py-1 text-ui text-text-primary placeholder:text-text-muted focus:outline-none"
        />
        <button
          type="button"
          disabled={!canSend}
          onClick={send}
          aria-label="Send question"
          {...tipProps(props.busy ? 'Waiting for Centurion to finish.' : 'Send question')}
          className={`${ROUND_BUTTON} bg-brand-700 text-text-on-brand hover:bg-brand-600 disabled:bg-armory-interactive disabled:text-text-muted`}
        >
          <ArrowUp size={15} aria-hidden />
        </button>
      </div>
    </div>
  );
}
