/**
 * The "Also in this file" block every destroy dialog carries. Shows movement
 * while the check runs, the places a term still lives once it has, and the
 * one choice about them. Says nothing at all when nothing was searched for
 * (boxes drawn by hand carry no term to look for).
 */

import {
  DISCLOSURE_CHECKING,
  DISCLOSURE_FAILED,
  DISCLOSURE_HEADING,
  DISCLOSURE_RULES,
  REMOVE_QUOTING_LABEL,
} from './disclosure-text';
import { useDisclosureStore } from './disclosure-store';

function Places({ lines }: { lines: readonly string[] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-text-primary">{DISCLOSURE_HEADING}</p>
      <ul className="flex max-h-32 flex-col gap-0.5 overflow-y-auto">
        {lines.map((line) => (
          <li key={line} className="text-xs leading-relaxed text-text-secondary">
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

function RemoveChoice() {
  const removeQuoting = useDisclosureStore((state) => state.removeQuoting);
  const setRemoveQuoting = useDisclosureStore((state) => state.setRemoveQuoting);
  return (
    <label className="flex cursor-pointer items-start gap-2">
      <input
        type="checkbox"
        checked={removeQuoting}
        onChange={(event) => setRemoveQuoting(event.target.checked)}
        className="mt-0.5 h-4 w-4 accent-brand-600"
      />
      <span className="text-xs leading-relaxed text-text-primary">{REMOVE_QUOTING_LABEL}</span>
    </label>
  );
}

export function DisclosureView() {
  const status = useDisclosureStore((state) => state.status);
  const lines = useDisclosureStore((state) => state.lines);
  const removable = useDisclosureStore((state) => state.removable);

  if (status === 'idle' || (status === 'ready' && lines.length === 0)) return null;
  return (
    <div className="flex flex-col gap-2 rounded-md border border-armory-border bg-armory-elevated p-3">
      {status === 'checking' && (
        <p data-working className="animate-pulse text-xs text-text-secondary">
          {DISCLOSURE_CHECKING}
        </p>
      )}
      {status === 'failed' && <p className="text-xs text-text-secondary">{DISCLOSURE_FAILED}</p>}
      {status === 'ready' && (
        <>
          <Places lines={lines} />
          {removable && <RemoveChoice />}
          <p className="text-xs leading-relaxed text-text-muted">{DISCLOSURE_RULES}</p>
        </>
      )}
    </div>
  );
}
