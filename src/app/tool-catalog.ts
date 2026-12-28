// #seam:tool-catalog
/**
 * The All tools list: every job the app does, by its full name, in the order a
 * litigator reaches for them. Config over code – a new job is a new entry here.
 * The panels themselves stay in `tool-registry.ts`; several entries here open
 * the same panel on a different tab, because "Add a signature" is a job and
 * "Stamps & Marks" is only where it happens to live.
 *
 * A tool's keyboard shortcut is written here and nowhere else: the All tools
 * rows, the find box and every tooltip read it from this list. The key itself
 * is registered by the hidden application menu (electron/menu-template.ts),
 * which cannot import this file, so tool-catalog.test.ts holds the two together.
 */

import type { LucideIcon } from 'lucide-react';
import {
  Bot,
  Combine,
  Droplets,
  Eraser,
  EyeOff,
  FileInput,
  FileOutput,
  FilePlus2,
  FormInput,
  Hash,
  Highlighter,
  Info,
  Layers,
  LayoutGrid,
  ListOrdered,
  MessageSquareText,
  PenLine,
  RotateCw,
  ScanText,
  Send,
  Stamp,
  TextCursorInput,
  Trash2,
  Type,
} from 'lucide-react';
import type { MenuAction } from '@shared/types';
import { createPdfFromFiles } from './document-actions';
import { shortcutProps, type ShortcutProps } from './shortcuts';
import {
  armComment,
  armHighlight,
  armText,
  flattenMarkups,
  openPageAction,
  openStamps,
  removeHiddenInformation,
  toggleTool,
} from './tool-actions';

export interface ToolEntry {
  id: string;
  /**
   * The job's full name, as the attorney would say it – and the ONE name it
   * goes by everywhere: All tools, the find box, the panel header, every
   * tooltip, the quick-tools bar, hints, menus and receipts.
   */
  title: string;
  /**
   * Where a place is too narrow for the full name (a toolbar button, a tab):
   * the same words, shortened by leaving words out – never a different word
   * ("Exhibit" for "Exhibit stamps", "Convert" for "Export or convert").
   * `tool-names.test.ts` holds every short name to that rule.
   */
  short?: string;
  /** One plain-English line under the name. */
  hint: string;
  icon: LucideIcon;
  run(): void;
  /** False for the few jobs that work with nothing open (combine, create). */
  needsDocument: boolean;
  /** The key that opens it, as the attorney reads it ("Ctrl+Shift+D"). */
  shortcut?: string;
  /** The menu command that carries `shortcut`; the menu is what registers the key. */
  menuAction?: MenuAction;
}

interface EntryOptions {
  needsDocument?: boolean;
  short?: string;
  shortcut?: string;
  menuAction?: MenuAction;
}

function entry(
  id: string,
  title: string,
  hint: string,
  icon: LucideIcon,
  run: () => void,
  { needsDocument = true, ...rest }: EntryOptions = {}
): ToolEntry {
  return { id, title, hint, icon, run, needsDocument, ...rest };
}

/** A shortcut and the menu command that registers it, always together. */
function key(shortcut: string, menuAction: MenuAction): EntryOptions {
  return { shortcut, menuAction };
}

function short(name: string): EntryOptions {
  return { short: name };
}

export const TOOL_CATALOG: readonly ToolEntry[] = [
  entry(
    'edit-text',
    'Edit text',
    'Change words already on the page',
    TextCursorInput,
    () => armText('edit'),
    { ...key('Ctrl+E', 'editText'), ...short('Edit') }
  ),
  entry(
    'add-text',
    'Add or cover text',
    'Type on the page, or cover and retype',
    Type,
    () => openStamps('text'),
    // Not "Add text": the tab holds Cover and retype and Edit text too.
    short('Text')
  ),
  entry(
    'highlight',
    'Highlight text',
    'Drag across words to highlight them – it becomes part of the page',
    Highlighter,
    () => armHighlight()
  ),
  entry('comment', 'Add a comment', 'Click the page to leave a note', MessageSquareText, () =>
    armComment()
  ),
  entry('organize', 'Organize pages', 'Reorder, rotate, delete, extract, split', LayoutGrid, () =>
    toggleTool('organize')
  ),
  entry(
    'delete-pages',
    'Delete pages',
    'Delete pages from this document',
    Trash2,
    () => openPageAction('delete'),
    key('Ctrl+Shift+D', 'deletePages')
  ),
  entry(
    'insert-pages',
    'Insert pages',
    'Add pages from another file',
    FileInput,
    () => openPageAction('insert-from'),
    key('Ctrl+Shift+I', 'insertPages')
  ),
  entry(
    'rotate-pages',
    'Rotate pages',
    'Turn pages left or right',
    RotateCw,
    () => openPageAction('rotate-cw'),
    key('Ctrl+Shift+R', 'rotatePages')
  ),
  entry(
    'combine',
    'Combine files',
    'Merge PDFs and Word files into one PDF',
    Combine,
    () => toggleTool('combine'),
    { needsDocument: false }
  ),
  entry(
    'create',
    'Create a PDF',
    'Open a Word file, image or spreadsheet as a PDF',
    FilePlus2,
    () => void createPdfFromFiles(),
    { needsDocument: false }
  ),
  entry('redact', 'Redact', 'Permanently remove text and images', EyeOff, () =>
    toggleTool('redact')
  ),
  entry(
    'scrub',
    'Remove hidden information',
    'Remove author metadata, comments, attachments, hidden text and layers – you choose from a list',
    Eraser,
    () => removeHiddenInformation()
  ),
  entry(
    'flatten',
    'Flatten markups and form fields',
    'Make highlights, stamps and filled-in fields part of the page – this does not remove hidden information',
    Layers,
    () => flattenMarkups()
  ),
  entry('bates', 'Bates numbering', 'Number every page of a production', Hash, () =>
    toggleTool('bates')
  ),
  entry(
    'exhibit',
    'Exhibit stamps',
    'Stamp exhibit labels and slip sheets',
    Stamp,
    () => openStamps('exhibit'),
    short('Exhibit')
  ),
  entry('watermark', 'Watermark', 'Mark pages Draft, Confidential and more', Droplets, () =>
    openStamps('watermark')
  ),
  entry('numbers', 'Page numbers', 'Add page numbers to the footer', ListOrdered, () =>
    openStamps('numbers')
  ),
  entry(
    'signature',
    'Add a signature',
    'Place your saved signature on the page',
    PenLine,
    () => openStamps('signature'),
    short('Signature')
  ),
  entry('forms', 'Fill in a form', 'Type into form fields and check boxes', FormInput, () =>
    toggleTool('forms')
  ),
  entry(
    'esign',
    'Request e-signatures',
    'Send the document out to be signed',
    Send,
    () => toggleTool('esign'),
    short('E-signatures')
  ),
  entry('ocr', 'Recognize text (OCR)', 'Make a scan searchable and selectable', ScanText, () =>
    toggleTool('ocr')
  ),
  entry(
    'export',
    'Export or convert',
    'Save as Word, images or plain text',
    FileOutput,
    () => toggleTool('export'),
    { ...key('Ctrl+Shift+E', 'exportAs'), ...short('Convert') }
  ),
  entry(
    'properties',
    'Document properties',
    'Title, author, page size, PDF version',
    Info,
    () => toggleTool('properties'),
    key('Ctrl+D', 'documentProperties')
  ),
  entry(
    'centurion',
    'Centurion AI assistant',
    'Ask questions about the document',
    Bot,
    () => toggleTool('centurion'),
    { needsDocument: false }
  ),
];

/** The catalog entry with this id; throws for an id the catalog does not have. */
export function catalogEntry(toolId: string): ToolEntry {
  const tool = TOOL_CATALOG.find((candidate) => candidate.id === toolId);
  if (tool === undefined) throw new RangeError(`No All tools entry "${toolId}".`);
  return tool;
}

/** The tool's one name. */
export function toolTitle(toolId: string): string {
  return catalogEntry(toolId).title;
}

/** The tool's name where room is short: its `short` name, or the full one. */
export function toolShortTitle(toolId: string): string {
  const tool = catalogEntry(toolId);
  return tool.short ?? tool.title;
}

/** The catalog entry a menu command opens, when that command is a tool's shortcut. */
export function toolForMenuAction(action: MenuAction): ToolEntry | undefined {
  return TOOL_CATALOG.find((tool) => tool.menuAction === action);
}

/**
 * A tooltip with the tool's shortcut after it ("Convert – … (Ctrl+Shift+E)"),
 * and the same key as `aria-keyshortcuts`, spread onto the control.
 */
export function withShortcut(text: string, toolId: string): ShortcutProps {
  return shortcutProps(text, TOOL_CATALOG.find((tool) => tool.id === toolId)?.shortcut);
}

/** The list narrowed by what was typed into "Find a tool". */
export function filterTools(query: string): readonly ToolEntry[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return TOOL_CATALOG;
  return TOOL_CATALOG.filter((tool) => `${tool.title} ${tool.hint}`.toLowerCase().includes(needle));
}
