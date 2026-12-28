/**
 * The tick boxes of a document prompt, and the lines under them. The ticks
 * live in the prompt store, so they are read with the answer, not here.
 */

import { toggleLine, useDocumentPromptStore } from './document-prompt';
import type { CheckLine } from './document-prompt';

function Line({ line, ticked }: { line: CheckLine; ticked: boolean }) {
  return (
    <li>
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          checked={ticked}
          onChange={() => toggleLine(line.id)}
          className="mt-0.5 h-4 w-4 shrink-0 accent-brand-600"
        />
        <span className="flex min-w-0 flex-col">
          <span className="text-ui text-text-primary">
            {line.label}
            {line.aside !== undefined && (
              <span className="ml-2 whitespace-nowrap rounded bg-armory-interactive px-1.5 py-px text-xs text-text-secondary">
                {line.aside}
              </span>
            )}
          </span>
          {line.note !== undefined && (
            <span className="text-xs leading-relaxed text-text-secondary">{line.note}</span>
          )}
        </span>
      </label>
    </li>
  );
}

export function PromptChecklist({
  lines,
  footnotes,
}: {
  lines: readonly CheckLine[];
  footnotes: readonly string[];
}) {
  const ticked = useDocumentPromptStore((state) => state.ticked);
  return (
    <div className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-1">
      <ul className="flex flex-col gap-1.5">
        {lines.map((line) => (
          <Line key={line.id} line={line} ticked={ticked.includes(line.id)} />
        ))}
      </ul>
      {footnotes.length > 0 && (
        <ul className="flex flex-col gap-0.5">
          {footnotes.map((note) => (
            <li key={note} className="text-xs leading-relaxed text-warning">
              {note}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
