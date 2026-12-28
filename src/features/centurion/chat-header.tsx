/**
 * The one row above the conversation: what Centurion reads, which model
 * answers, and a "…" for the rest. Each opens a section under the row that
 * pushes the conversation down rather than covering it (UI golden rule 1), one
 * at a time, all shut to begin with.
 */

import { useRef } from 'react';
import type { ReactNode } from 'react';
import { ChevronDown, Ellipsis, FileText, KeyRound, SquarePen, TriangleAlert } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AiSettings } from '@shared/centurion-models';
import type { DocumentSession } from '@shared/types';
import { tipProps } from '@renderer/app/shortcuts';
import { ICON_BUTTON, ROW } from '@renderer/components/panel';
import { useRedactionStore } from '@renderer/features/redact/redaction-store';
import { countMarks } from '@shared/redaction-count';
import { contextChip, withheldNotice } from './ask-payload';
import { newConversation } from './centurion-actions';
import type { ContextSelection } from './ask-payload';
import type { HeaderSection } from './centurion-setup';
import { useCenturionStore } from './centurion-store';
import { ContextSelector } from './context-selector';
import { KeysForm } from './keys-form';
import { providerName, shortModelName } from './model-options';
import { ModelPicker } from './model-picker';
import { isPlainKey } from '@renderer/lib/keys';

const SECTION_ID = 'centurion-header-section';

/** The document the chat is about, and how much of it goes along. */
export interface ChatDocument {
  session: DocumentSession;
  selection: ContextSelection;
  busy: boolean;
}

function disclosure(section: HeaderSection, open: HeaderSection | null) {
  const isOpen = open === section;
  return {
    type: 'button' as const,
    'data-section': section,
    'aria-expanded': isOpen,
    'aria-controls': isOpen ? SECTION_ID : undefined,
    onClick: () => useCenturionStore.getState().toggleSection(section),
  };
}

interface ChipProps {
  section: HeaderSection;
  open: HeaderSection | null;
  label: string;
  tip: string;
  icon?: ReactNode;
}

function Chip({ section, open, label, tip, icon }: ChipProps) {
  const isOpen = open === section;
  return (
    <button
      {...disclosure(section, open)}
      {...tipProps(tip)}
      className={`flex h-7 min-w-0 items-center gap-1 rounded-md px-1.5 text-xs transition-colors duration-150 hover:bg-armory-interactive hover:text-text-primary ${
        isOpen ? 'bg-armory-interactive text-text-primary' : 'text-text-secondary'
      }`}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
      <ChevronDown
        size={12}
        aria-hidden
        className={`shrink-0 text-text-muted transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
      />
    </button>
  );
}

function MenuItem(props: { icon: LucideIcon; label: string; onClick(): void }) {
  const Icon = props.icon;
  return (
    <button type="button" onClick={props.onClick} className={`${ROW.base} ${ROW.off}`}>
      <Icon size={14} className="mr-2 inline-block align-[-2px]" aria-hidden />
      {props.label}
    </button>
  );
}

function Menu({ document }: { document: ChatDocument | null }) {
  const { closeSection, openKeys } = useCenturionStore.getState();
  return (
    <div className="-mx-2 flex flex-col">
      {document !== null && (
        <MenuItem
          icon={SquarePen}
          label="New conversation"
          onClick={() => {
            newConversation(document.session.id);
            closeSection();
          }}
        />
      )}
      <MenuItem icon={KeyRound} label="Keys and model" onClick={() => openKeys(null)} />
    </div>
  );
}

interface SectionProps {
  settings: AiSettings;
  document: ChatDocument | null;
  withheld: string | null;
}

/** "Keys and model" shows both: the model is the other thing a key decides. */
function KeysAndModel({ settings }: { settings: AiSettings }) {
  const keysFor = useCenturionStore((state) => state.keysFor);
  const { openSection } = useCenturionStore.getState();
  return (
    <div className="flex flex-col gap-3">
      <KeysForm settings={settings} keysFor={keysFor} />
      <div className="-mx-2 flex">
        <button
          type="button"
          onClick={() => openSection('model')}
          className={`${ROW.base} ${ROW.off}`}
        >
          Model: {shortModelName(settings.modelId)} – change
        </button>
      </div>
    </div>
  );
}

function SectionBody({ section, ...props }: SectionProps & { section: HeaderSection }) {
  const { openKeys, closeSection } = useCenturionStore.getState();
  if (section === 'menu') return <Menu document={props.document} />;
  if (section === 'keys') return <KeysAndModel settings={props.settings} />;
  if (section === 'model') {
    return <ModelPicker settings={props.settings} onAddKey={openKeys} onChosen={closeSection} />;
  }
  if (props.document === null) return null;
  return (
    <ContextSelector
      session={props.document.session}
      selection={props.document.selection}
      provider={providerName(props.settings)}
      withheld={props.withheld}
      disabled={props.document.busy}
    />
  );
}

function ContextChip(props: {
  document: ChatDocument;
  open: HeaderSection | null;
  withheld: string | null;
}) {
  const Icon = props.withheld === null ? FileText : TriangleAlert;
  return (
    <Chip
      section="context"
      open={props.open}
      label={contextChip(props.document.selection)}
      tip={props.withheld ?? 'What Centurion reads'}
      icon={
        <Icon
          size={13}
          aria-hidden
          className={`shrink-0 ${props.withheld === null ? 'text-text-muted' : 'text-warning'}`}
        />
      }
    />
  );
}

interface ChatHeaderProps {
  settings: AiSettings;
  document: ChatDocument | null;
}

export function ChatHeader({ settings, document }: ChatHeaderProps) {
  const row = useRef<HTMLDivElement>(null);
  const open = useCenturionStore((state) => state.section);
  const pendingMarks = useRedactionStore((state) =>
    document !== null && state.docId === document.session.id ? countMarks(state.marks) : 0
  );
  const withheld = withheldNotice(pendingMarks);

  /** Esc shuts the section and gives the keyboard back to the button that opened it. */
  function onKeyDown(event: React.KeyboardEvent): void {
    if (!isPlainKey(event, 'Escape') || open === null) return;
    event.stopPropagation();
    const opener = open === 'keys' ? 'menu' : open;
    useCenturionStore.getState().closeSection();
    row.current?.querySelector<HTMLElement>(`[data-section="${opener}"]`)?.focus();
  }

  return (
    <div
      className="flex max-h-[70%] shrink-0 flex-col border-b border-armory-border"
      onKeyDown={onKeyDown}
    >
      <div ref={row} className="flex h-9 shrink-0 items-center gap-1 px-2">
        {document !== null && <ContextChip document={document} open={open} withheld={withheld} />}
        <Chip
          section="model"
          open={open}
          label={shortModelName(settings.modelId)}
          tip="Which model answers"
        />
        <button
          {...disclosure('menu', open)}
          {...tipProps('New conversation, keys and model')}
          aria-label="More"
          className={`ml-auto ${ICON_BUTTON}`}
        >
          <Ellipsis size={15} aria-hidden />
        </button>
      </div>
      {open !== null && (
        <div id={SECTION_ID} className="min-h-0 overflow-y-auto px-4 pb-3 pt-1">
          <SectionBody section={open} settings={settings} document={document} withheld={withheld} />
        </div>
      )}
    </div>
  );
}
