/**
 * "Find text or a tool" – one box on the toolbar for both, as in Acrobat. An
 * attorney who cannot remember where Bates numbering lives types "bates"; one
 * who wants a word in the transcript types it and presses Enter, exactly as
 * before. Typing opens a short list under the box: the matching tools, each
 * with its shortcut, and the count of hits in this document. Ctrl+F puts the
 * cursor here from anywhere, with or without a document open.
 */

import { useRef } from 'react';
import { Search } from 'lucide-react';
import { useLayoutStore } from '../../app/shell/layout-store';
import { shortcutProps } from '../../app/shortcuts';
import { LIST_ID, optionId } from './box-options';
import { FindDropdown } from './find-dropdown';
import { useFindBox } from './use-find-box';

/** Ctrl+F is handled in use-find-box.ts; this is how the box names it. */
const TIP = shortcutProps('Find text or a tool', 'Ctrl+F');

export function FindBox() {
  const { find, showList, highlight, options, textRow, keys, inputRef, ...set } = useFindBox();
  const anchorRef = useRef<HTMLLabelElement>(null);
  const isShowingHits = useLayoutStore((state) => state.isFindOpen) && find.hasSearched;

  return (
    <label
      ref={anchorRef}
      // A plain browser tip: the layer's would cover the list that opens under the box.
      title={TIP['data-tip']}
      className={`flex h-8 w-60 shrink-0 max-[1080px]:w-44 items-center gap-2 rounded-md border bg-armory-base px-2 transition-colors duration-150 focus-within:border-armory-focus ${
        isShowingHits ? 'border-brand-400' : 'border-armory-border'
      }`}
    >
      <Search size={14} className="shrink-0 text-text-muted" aria-hidden />
      <input
        ref={inputRef}
        value={find.query}
        onChange={(event) => {
          find.setQuery(event.target.value);
          set.reopen(event.target.value);
        }}
        onFocus={() => !find.isCurrent && set.reopen(find.query)}
        onBlur={() => set.setOpen(false)}
        onKeyDown={keys.onKeyDown}
        placeholder="Find text or a tool"
        aria-label="Find text or a tool"
        aria-keyshortcuts={TIP['aria-keyshortcuts']}
        role="combobox"
        aria-expanded={showList}
        aria-controls={LIST_ID}
        aria-autocomplete="list"
        aria-activedescendant={showList && highlight >= 0 ? optionId(highlight) : undefined}
        className="min-w-0 flex-1 bg-transparent text-ui text-text-primary placeholder:text-text-muted focus:outline-none"
      />
      {showList && (
        <FindDropdown
          anchorRef={anchorRef}
          query={find.query}
          options={options}
          highlight={highlight}
          textRow={textRow}
          onHighlight={set.setHighlight}
          onChoose={(index) => keys.choose(options[index])}
        />
      )}
    </label>
  );
}
