/**
 * The panel's account of what a search did not cover: the plain notes, and the
 * related places with a button each. Adding one is always the attorney's click.
 */

import { digits } from '@shared/plural';
import type { RelatedPlace } from '@renderer/components/viewer';
import { relatedHeading, relatedLabel } from './search-findings';
import type { SearchFindings } from './search-findings';

interface SearchFindingsViewProps {
  findings: SearchFindings;
  disabled: boolean;
  onMark(places: readonly RelatedPlace[]): void;
  onShow(place: RelatedPlace): void;
}

const QUIET_BUTTON =
  'rounded-md border border-armory-border-strong px-2 py-1 text-xs text-text-secondary ' +
  'transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary ' +
  'disabled:cursor-not-allowed disabled:text-text-muted';

function RelatedList({ findings, disabled, onMark, onShow }: SearchFindingsViewProps) {
  const { related } = findings;
  if (related.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-ui leading-relaxed text-text-primary">{relatedHeading(related.length)}</p>
      {/* More than five scroll rather than push the panel down. */}
      <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto pr-1">
        {related.map((place) => (
          <li key={place.match.index} className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onShow(place)}
              title={`${relatedLabel(place)} (click to go to the page)`}
              className="flex-1 truncate rounded-md px-2 py-1 text-left text-xs text-text-secondary transition-colors duration-150 hover:bg-armory-interactive"
            >
              {relatedLabel(place)}
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onMark([place])}
              className={QUIET_BUTTON}
            >
              Mark
            </button>
          </li>
        ))}
      </ul>
      {related.length > 1 && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onMark(related)}
          className={QUIET_BUTTON}
        >
          {`Mark all ${digits(related.length)} of these too`}
        </button>
      )}
    </div>
  );
}

export function SearchFindingsView(props: SearchFindingsViewProps) {
  const { notes, related } = props.findings;
  if (notes.length === 0 && related.length === 0) return null;
  return (
    <div className="flex flex-col gap-3 rounded-md border border-warning/40 bg-armory-elevated p-3">
      {notes.map((note) => (
        <p key={note} className="text-ui leading-relaxed text-text-primary">
          {note}
        </p>
      ))}
      <RelatedList {...props} />
    </div>
  );
}
