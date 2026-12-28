/**
 * What the renderer may ask about turning OTHER files into PDFs (the convert
 * lane). The conversion itself is invisible to the renderer: `file:open` on a
 * .docx or a .png hands back a DocumentSession like any PDF, unsaved. Types
 * only, re-exported type-only from @shared/types. The extension list is a
 * value and lives in ./convert-inputs.ts.
 */

import type { DocumentSession } from './types';

/**
 * The files on this computer a converted web page asked for, by name relative
 * to the page's folder ("statement_files/logo.png", "scan.png").
 */
export interface ConversionLocalFiles {
  /** Loaded into the PDF: the page's companion folder, and files the attorney included. */
  used: string[];
  /** Directly beside the page, asked for and NOT loaded; the attorney may include them. */
  offered: string[];
}

/** How `file:open` should convert a web page; ignored for every other file. */
export interface OpenFileOptions {
  /** Files beside the page to load this time, by name: the ones the attorney ticked. */
  includeLocalFiles?: string[];
}

/** What `file:open` answers: the session, plus what a conversion has to say about it. */
export interface OpenedDocument extends DocumentSession {
  /** Receipt sentences (what a web page loaded and did not load); absent when there are none. */
  notes?: string[];
  /** The same local files as the notes name, as a list the notice can offer to include. */
  localFiles?: ConversionLocalFiles;
}

export interface ConvertEngineStatus {
  /** Stable id, e.g. 'word', 'excel', 'powerpoint', 'builtin-docx', 'image', 'text'. */
  id: string;
  /** Plain-English name, e.g. "Microsoft Word". */
  label: string;
  available: boolean;
  /** What it handles, and why it is or is not available on this computer. */
  note: string;
}

export interface ConvertSupport {
  /** Lowercase extensions WITH the dot this computer can turn into a PDF right now. */
  extensions: string[];
  engines: ConvertEngineStatus[];
}
