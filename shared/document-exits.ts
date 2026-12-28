// #seam:document-exits
/**
 * Every way an open document can leave this computer, as data. Config over
 * code: a new way out is a row here, and `document-exits.test.ts` fails a
 * channel that reaches the network or writes a file and is in neither table.
 *
 * `asks` says who tells the attorney what goes with the document:
 *   - 'carried' – the shared gate (`electron/services/leave-gate.ts`): main
 *     surveys the very bytes that will leave, the strip lists what they still
 *     carry, and main refuses the exit until the attorney has answered;
 *   - 'own'     – the exit already says what goes, in the place named in `why`.
 */

import type { CarriedKind } from './carried';
import { CARRIED_KINDS } from './carried';
import type { GuardedChannel } from './ipc-policy';

export interface DocumentExit {
  channel: GuardedChannel;
  /** What goes out, in plain words. */
  leavesAs: string;
  asks: 'carried' | 'own';
  /** 'carried' only: the findings that matter for this way out. */
  shows: readonly CarriedKind[];
  why: string;
}

/**
 * Paper shows what the page shows, with the layers set to print: of everything
 * a file carries, its comments and the content that shows only when printed.
 */
const ON_PAPER: readonly CarriedKind[] = ['comments', 'print-layers', 'unchecked'];

export const DOCUMENT_EXITS = {
  esign: {
    channel: 'esign:createRequest',
    leavesAs: 'the whole PDF as it is open, uploaded to the signing service',
    asks: 'carried',
    shows: CARRIED_KINDS,
    why: 'the file itself goes, with everything in it',
  },
  print: {
    channel: 'app:print',
    leavesAs: 'a picture of each page, as the screen shows it but with the layers set to print',
    asks: 'carried',
    shows: ON_PAPER,
    why: 'highlights, note icons and print-only layers are drawn on the paper; nothing else hidden in the file is',
  },
  export: {
    channel: 'export:run',
    leavesAs: 'pictures, plain text or a Word file made from the pages',
    asks: 'own',
    shows: [],
    why: 'the export panel checks for text nobody can see before it writes, and comments are not exported',
  },
  centurion: {
    channel: 'ai:ask',
    leavesAs: 'the text of the chosen pages, sent to Anthropic',
    asks: 'own',
    shows: [],
    why: 'the Centurion panel says what is sent, withholds text under pending marks and labels hidden text',
  },
} as const satisfies Record<string, DocumentExit>;

export type ExitId = keyof typeof DOCUMENT_EXITS;

/** The ways out the shared gate stands before. */
export type GatedExit = {
  [K in ExitId]: (typeof DOCUMENT_EXITS)[K]['asks'] extends 'carried' ? K : never;
}[ExitId];

export const GATED_EXITS = (Object.keys(DOCUMENT_EXITS) as ExitId[]).filter(
  (id): id is GatedExit => DOCUMENT_EXITS[id].asks === 'carried'
);

export function isGatedExit(value: string): value is GatedExit {
  return (GATED_EXITS as readonly string[]).includes(value);
}

/**
 * Channels that reach the network or write a file, and are NOT a document
 * leaving: each with the reason. Saving is local – the attorney chose the
 * place on their own disk and sends the file, if at all, with another program.
 */
export const NOT_AN_EXIT: Partial<Record<GuardedChannel, string>> = {
  'file:save': 'local: the document’s own file',
  'file:saveAs': 'local: a copy where the attorney chose',
  'ocr:bulk': 'local: searchable copies beside the originals or in a chosen folder',
  'redact:saveReport': 'local: the redaction report, which holds no document text unless asked',
  'esign:exportFillable': 'local: a fillable copy where the attorney chose; nothing is sent',
  'comments:exportSummary': 'local: a summary of the comments, saved where the attorney chose',
  'esign:emailRequests': 'sends signing links, never the document',
  'esign:status': 'sends a request number only',
  'app:openExternal': 'hands a web address to the browser',
  'update:check': 'asks the release feed for the newest version; nothing from a document',
  'update:download': 'downloads the installer; nothing from a document',
  'feedback:send': 'the attorney’s own words and facts about the program; nothing from a document',
};
