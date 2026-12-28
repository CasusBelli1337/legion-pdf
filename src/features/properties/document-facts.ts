/**
 * What the Document Properties panel says, worked out from plain numbers and
 * strings so every wording is tested: the PDF's own description fields, the
 * file, and the pages. Nothing here reads a file – the hook hands it what
 * pdf.js and the main process found.
 */

import type { PdfSignature, SignatureStatus } from '@shared/signed-pdf';
import type { PageSize } from '@shared/types';
import { removedNotice, signedWarning } from '../signed/signed-messages';
import { describePageSizes } from './page-sizes';
import { formatPdfDate } from './pdf-date';
import { describeForm, describeText, type TextFactInputs } from './text-facts';

/** The document information fields pdf.js reports that the panel shows. */
export interface PdfInfo {
  Title?: string;
  Author?: string;
  Subject?: string;
  Keywords?: string;
  Creator?: string;
  Producer?: string;
  CreationDate?: string;
  ModDate?: string;
  PDFFormatVersion?: string;
  /** Set when the file is encrypted: the security handler's name ("Standard"). */
  EncryptFilterName?: string;
}

const INFO_KEYS = [
  'Title',
  'Author',
  'Subject',
  'Keywords',
  'Creator',
  'Producer',
  'CreationDate',
  'ModDate',
  'PDFFormatVersion',
  'EncryptFilterName',
] as const satisfies ReadonlyArray<keyof PdfInfo>;

/** pdf.js types `info` as a bare object; only non-empty strings are kept. */
export function readInfo(raw: unknown): PdfInfo {
  const info: PdfInfo = {};
  if (typeof raw !== 'object' || raw === null) return info;
  for (const key of INFO_KEYS) {
    const value: unknown = Reflect.get(raw, key);
    if (typeof value === 'string' && value.trim() !== '') info[key] = value.trim();
  }
  return info;
}

export interface FactInputs extends TextFactInputs {
  filePath: string | null;
  byteLength: number;
  dirty: boolean;
  pageCount: number;
  /** Null while pdf.js is still reading the file. */
  info: PdfInfo | null;
  /** Page sizes read so far, in points. */
  sizes: readonly PageSize[];
  /** Digital signatures: null while they are being read, 'unknown' when that failed. */
  signature: SignatureStatus | 'unknown' | null;
  /** The zone dates are shown in; this computer's when left out. */
  timeZone?: string;
}

export interface Fact {
  label: string;
  value: string;
  /** "Not set" and "Checking" read quieter than a real value. */
  quiet?: boolean;
  /** A folder on disk: shown broken only at its separators, with Copy and Show in folder. */
  path?: string;
  /** The document's own file, which Show in folder selects in that folder. */
  file?: string;
}

export interface FactGroup {
  title: string;
  facts: Fact[];
}

const NOT_SET: Omit<Fact, 'label'> = { value: 'Not set', quiet: true };
const READING: Omit<Fact, 'label'> = { value: 'Reading the file', quiet: true };

function field(label: string, info: PdfInfo | null, value: string | undefined): Fact {
  if (info === null) return { label, ...READING };
  return value === undefined ? { label, ...NOT_SET } : { label, value };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes.toLocaleString('en-US')} bytes`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

function folderOf(filePath: string): string {
  const cut = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return cut > 0 ? filePath.slice(0, cut) : filePath;
}

function folderFact(filePath: string | null): Fact {
  if (filePath === null) return { label: 'Folder', value: 'Not saved yet', quiet: true };
  const folder = folderOf(filePath);
  return { label: 'Folder', value: folder, path: folder, file: filePath };
}

function describeEncryption(info: PdfInfo | null): Omit<Fact, 'label'> {
  if (info === null) return READING;
  const handler = info.EncryptFilterName;
  if (handler === undefined) return { value: 'No' };
  return { value: handler === 'Standard' ? 'Yes – password security' : `Yes – ${handler}` };
}

/** "Daniel R. Ashford on Dec 1, 2026, 3:30 PM PST" – whatever of it the file gives. */
function signerLine(signature: PdfSignature, timeZone: string | undefined): string {
  const who =
    signature.kind === 'timestamp'
      ? 'a time stamp'
      : (signature.signer ?? 'someone the file does not name');
  const when = formatPdfDate(signature.signedAt ?? undefined, timeZone);
  return when === undefined ? who : `${who} on ${when}`;
}

/**
 * "Yes – by ..." names each signature with its date, then repeats the notice's
 * warning: this panel is where it stays once the notice above the page is closed.
 */
export function describeSigned(
  status: FactInputs['signature'],
  timeZone?: string
): Omit<Fact, 'label'> {
  if (status === null) return { value: 'Checking', quiet: true };
  if (status === 'unknown') return { value: 'Could not check', quiet: true };
  const { signatures, removed } = status;
  if (signatures.length === 0) {
    return { value: removed === null ? 'No' : `No. ${removedNotice(removed)}` };
  }
  return {
    value: `Yes – by ${signatures.map((item) => signerLine(item, timeZone)).join('; ')}. ${signedWarning(signatures)}`,
  };
}

function describedBy(info: PdfInfo | null): Fact[] {
  return [
    field('Title', info, info?.Title),
    field('Author', info, info?.Author),
    field('Subject', info, info?.Subject),
    field('Keywords', info, info?.Keywords),
  ];
}

function fileFacts(inputs: FactInputs): Fact[] {
  const { info, timeZone } = inputs;
  const size = formatBytes(inputs.byteLength);
  return [
    folderFact(inputs.filePath),
    { label: 'File size', value: inputs.dirty ? `${size}, with unsaved changes` : size },
    field('Created', info, formatPdfDate(info?.CreationDate, timeZone)),
    field('Modified', info, formatPdfDate(info?.ModDate, timeZone)),
    field('Made with', info, info?.Creator),
    field('PDF producer', info, info?.Producer),
    field('PDF version', info, info?.PDFFormatVersion),
    { label: 'Encrypted', ...describeEncryption(info) },
    { label: 'Digitally signed', ...describeSigned(inputs.signature, timeZone) },
  ];
}

export function documentFacts(inputs: FactInputs): FactGroup[] {
  return [
    { title: 'Description', facts: describedBy(inputs.info) },
    { title: 'File', facts: fileFacts(inputs) },
    {
      title: 'Pages',
      facts: [
        { label: 'Pages', value: inputs.pageCount.toLocaleString('en-US') },
        { label: 'Page size', ...describePageSizes(inputs.sizes) },
        { label: 'Searchable text', ...describeText(inputs) },
        { label: 'Fillable form', ...describeForm(inputs.formFields) },
      ],
    },
  ];
}
