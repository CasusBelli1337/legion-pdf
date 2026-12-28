/**
 * A folder path the attorney can read, copy and open. A long Windows path
 * ("C:\Users\…\Ashford v. Halverson\Discovery") broke anywhere – mid-name, at
 * a hyphen – in a narrow pane, which made it hard to read back; here each
 * folder name is one unbreakable piece and a line only ever ends after a
 * separator. A single name too long for the whole line still wraps inside
 * itself rather than running out of the pane.
 */

import { useState } from 'react';
import { LINK } from '@renderer/components/panel';
import { pathPieces } from './path-pieces';

function CopyPath({ path }: { path: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={LINK}
      onClick={() => {
        void navigator.clipboard
          .writeText(path)
          .then(() => setCopied(true))
          .catch(() => undefined);
      }}
    >
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}

/**
 * Show in folder selects the document's own file in its folder: a file main
 * itself opened, so it may be revealed (never opened) – lane 15's path grants.
 */
export function FolderPath({ path, file }: { path: string; file?: string }) {
  return (
    <span className="flex flex-col gap-1">
      <span className="select-text">
        {pathPieces(path).map((piece, index) => (
          <span key={index}>
            <span className="inline-block max-w-full [overflow-wrap:anywhere]">{piece}</span>
            <wbr />
          </span>
        ))}
      </span>
      <span className="flex gap-3">
        <CopyPath path={path} />
        {file !== undefined && (
          <button
            type="button"
            className={LINK}
            onClick={() => void window.librarius.app.showInFolder(file).catch(() => undefined)}
          >
            Show in folder
          </button>
        )}
      </span>
    </span>
  );
}
