/** Page count, selection count, and the two selection shortcuts. */

import { LINK, TYPE } from '@renderer/components/panel';

interface PanelHeaderProps {
  pageCount: number;
  selectedCount: number;
  onSelectAll(): void;
  onClear(): void;
}

export function PanelHeader({ pageCount, selectedCount, onSelectAll, onClear }: PanelHeaderProps) {
  return (
    <header className="flex shrink-0 items-center justify-between border-b border-armory-border px-4 py-2">
      <span className={TYPE.help}>
        {pageCount} {pageCount === 1 ? 'page' : 'pages'}
        {selectedCount > 0 ? ` · ${selectedCount} selected` : ''}
      </span>
      <div className="flex gap-3">
        <button type="button" onClick={onSelectAll} className={LINK}>
          Select all
        </button>
        <button type="button" onClick={onClear} className={LINK}>
          Select none
        </button>
      </div>
    </header>
  );
}
