/**
 * The notice a converted web page leaves above the footer: every local file
 * that went into the PDF, by name, and every file beside the page that the
 * page asked for and did NOT get, with the choice to convert again with them.
 *
 * The box is unticked on purpose. A page from someone else can ask for any
 * file that happens to sit in the same folder – another client's scan in
 * Downloads – so nothing beside the page is loaded until the attorney has read
 * the names and said so (red team R6-M1).
 *
 * Part of the layout like the footer's own message strip: it pushes the page
 * up, it never covers it.
 */

import { useState } from 'react';
import { FileWarning, Files, RefreshCw, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { countOf } from '@shared/plural';
import { Button, CheckRow, TYPE } from '@renderer/components/panel';
import { useAppStore } from '@renderer/app/store';
import { convertAgainWithLocalFiles } from './convert-again';
import { useConversionRecord, useConversionStore } from './conversion-store';

/** Long lists scroll inside the notice rather than pushing the page off the window. */
function FileNames({ names }: { names: readonly string[] }) {
  return (
    <ul className="flex max-h-24 flex-wrap gap-x-3 gap-y-0.5 overflow-y-auto font-mono text-xs text-text-primary">
      {names.map((name) => (
        <li key={name} className="break-all">
          {name}
        </li>
      ))}
    </ul>
  );
}

function Block({
  icon: Icon,
  mark,
  title,
  children,
}: {
  icon: LucideIcon;
  mark: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon size={15} className={`mt-0.5 shrink-0 ${mark}`} aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className={TYPE.heading}>{title}</p>
        {children}
      </div>
    </div>
  );
}

function OfferedFiles({ docId, names, page }: { docId: string; names: string[]; page: string }) {
  const [include, setInclude] = useState(false);
  const busy = useAppStore((state) => state.busy !== null);
  const were = names.length === 1 ? 'was' : 'were';
  return (
    <Block
      icon={FileWarning}
      mark="text-warning"
      title={`${countOf(names.length, 'file')} beside ${page} ${were} not loaded`}
    >
      <p className={TYPE.body}>
        The page asks for {names.length === 1 ? 'this file' : 'these files'} from its own folder,
        but {names.length === 1 ? 'it is' : 'they are'} not part of the saved page, so{' '}
        {names.length === 1 ? 'it is' : 'they are'} not in this PDF. Read the{' '}
        {names.length === 1 ? 'name' : 'names'} first – a page from someone else can ask for any
        file that sits in the same folder.
      </p>
      <FileNames names={names} />
      <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
        <CheckRow
          label={`Include ${names.length === 1 ? 'this 1 local file' : `these ${names.length.toLocaleString('en-US')} local files`}`}
          checked={include}
          disabled={busy}
          onChange={setInclude}
        />
        <Button
          kind="secondary"
          icon={RefreshCw}
          disabled={!include || busy}
          title={include ? undefined : 'Tick the box first'}
          onClick={() => void convertAgainWithLocalFiles(docId)}
        >
          Convert again
        </Button>
      </div>
    </Block>
  );
}

function UsedFiles({ names }: { names: string[] }) {
  return (
    <Block
      icon={Files}
      mark="text-text-muted"
      title={`${countOf(names.length, 'local file')} ${names.length === 1 ? 'is' : 'are'} in this PDF`}
    >
      <FileNames names={names} />
    </Block>
  );
}

/** About the document in front, so it leaves and returns with its tab. */
export function ConversionNotice() {
  const docId = useAppStore((state) => state.activeId);
  const record = useConversionRecord(docId);
  if (docId === null || record === null) return null;
  const { used, offered } = record.localFiles;
  return (
    <section
      aria-label="Local files this web page asked for"
      className="flex items-start gap-3 border-b border-armory-border bg-armory-elevated px-3 py-2"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {offered.length > 0 && (
          // Keyed by document: a tick never carries over to another page's list.
          <OfferedFiles key={docId} docId={docId} names={offered} page={record.sourceName} />
        )}
        {used.length > 0 && <UsedFiles names={used} />}
      </div>
      <button
        type="button"
        onClick={() => useConversionStore.getState().forget(docId)}
        aria-label="Close the local files notice"
        title="Close"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-sm text-text-muted hover:bg-armory-interactive hover:text-text-primary"
      >
        <X size={12} aria-hidden />
      </button>
    </section>
  );
}
