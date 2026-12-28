/**
 * Who made this, on the right of the status footer. Quiet on purpose: the
 * attorney's document is the point, and this is a maker's mark, not an advert.
 * The blurb is the first thing to go: it hides while the footer carries a
 * notice or an error, and it hides WHOLE when there is no room for all of it –
 * the row wraps, and only its first line shows – so it is never cut mid-word.
 */

const BLURB = 'Built by Legion – actually reliable litigation drafting at AI speed';
const SITE = 'legion.law';
const SITE_URL = 'https://www.legion.law';

export function LegionCredit({ quiet = false }: { quiet?: boolean }) {
  return (
    // Right to left, the link first: it holds its place, and what does not fit beside it wraps away.
    <span className="ml-auto flex h-7 min-w-24 flex-1 flex-row-reverse flex-wrap gap-x-1.5 overflow-hidden pl-3">
      <button
        type="button"
        onClick={() => void window.librarius.app.openExternal(SITE_URL).catch(() => undefined)}
        title={`Open ${SITE_URL} in your browser`}
        className="readout h-7 shrink-0 text-text-muted underline decoration-dotted underline-offset-2 transition-colors duration-150 hover:text-brand-400"
      >
        {SITE}
      </button>
      {!quiet && (
        <span className="readout h-7 shrink-0 leading-7 whitespace-nowrap text-text-muted">
          {BLURB} <span aria-hidden>·</span>
        </span>
      )}
    </span>
  );
}
