/**
 * The slim strip on the right edge, as in Acrobat: one icon per side panel at
 * the top (pressing the open one shuts it, so the document can have the whole
 * window), and the page and zoom controls at the foot. The strip itself never
 * goes away – it is how the panels come back.
 */

import { tipProps } from '../../app/shortcuts';
import { useLayoutStore } from '../../app/shell/layout-store';
import { TOOLBAR_BUTTON, TOOLBAR_PRESSED } from '../../app/shell/toolbar';
import { useViewNavSlot } from '../viewer';
import { RAIL_ENTRIES } from './rail-entries';

export function RailStrip() {
  const open = useLayoutStore((state) => state.railPanel);
  const toggle = useLayoutStore((state) => state.toggleRailPanel);
  const setSlot = useViewNavSlot((state) => state.setElement);

  return (
    <nav
      aria-label="Side panels"
      className="flex w-11 shrink-0 flex-col items-center border-l border-armory-border bg-armory-surface py-2"
    >
      <div className="flex flex-col items-center gap-1">
        {RAIL_ENTRIES.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            className={`${TOOLBAR_BUTTON} ${open === id ? TOOLBAR_PRESSED : ''}`}
            onClick={() => toggle(id)}
            aria-label={title}
            aria-pressed={open === id}
            {...tipProps(open === id ? `Hide ${title.toLowerCase()}` : title, 'left')}
          >
            <Icon size={17} aria-hidden />
          </button>
        ))}
      </div>
      <div ref={setSlot} className="mt-auto" />
    </nav>
  );
}
