/**
 * What the attorney reads when a file cannot be opened, read or saved: short
 * plain sentences that say what happened and what to do – never "ENOENT", never
 * "ERR_FILE_NOT_FOUND (-6) loading 'file:///…'".
 *
 * One table, config over code. The main process applies it
 * at its file doors (pdf-intake, `file:open`, the atomic write), where Node's
 * error code and the path are still in hand; the renderer runs the same table
 * over whatever text crossed the IPC bridge, as the net under every other path.
 * The technical message goes to the log, never to the footer.
 */

import { platformWords } from './platform';
import { countOf } from './plural';
import { PRODUCT_NAME } from './product';
import { MAX_PAGES } from './size-limits';

export type PlainErrorKind =
  | 'pathTooLong'
  | 'notFound'
  | 'folder'
  | 'busy'
  | 'noPermission'
  | 'networkGone'
  | 'diskFull'
  | 'tooLarge'
  | 'tooManyPages'
  | 'emptyFile'
  | 'notPdf'
  | 'locked'
  | 'damaged'
  | 'damagedInside';

/**
 * Reading a file in (open, combine, insert, convert) or writing one out: a save,
 * or an export, whose way to another place is "Change…" in its panel, not Save As.
 */
export type FileAction = 'open' | 'save' | 'export';

export interface FileContext {
  /** The file the failure is about; read from the message when not given. */
  filePath?: string | null;
  action?: FileAction;
  /**
   * The failure came from reading the PDF's own structure, where a stray
   * TypeError means a malformed file rather than a fault in the app.
   */
  parsing?: boolean;
}

export interface ErrorFacts {
  code: string | null;
  text: string;
  path: string | null;
  parsing: boolean;
}

/** How a sentence names the file: by its own name, or "that file" when none is known. */
export interface FileWords {
  subject: string;
  object: string;
}

type Sentence = (file: FileWords) => string;

export interface PlainErrorRule {
  kind: PlainErrorKind;
  /** Node, Chromium and Legion error codes: `error.code`, or the code a message starts with. */
  codes: readonly string[];
  /** Wording that names this failure where no code travels with it. */
  patterns: readonly RegExp[];
  /** A test codes and wording cannot express: a path's length, a parse that failed. */
  when?: (facts: ErrorFacts) => boolean;
  open: Sentence;
  /** Saving gets its own sentence where the remedy differs. */
  save?: Sentence;
}

/** Windows refuses a full path of 260 characters or more in most programs. */
export const WINDOWS_MAX_PATH = 260;

const WINDOWS_PATH = /^(?:[a-z]:[\\/]|\\\\)/i;
const UNC_PATH = /^(?:\\\\|\/\/)[^\\/]/;

function tooLongForWindows(facts: ErrorFacts): boolean {
  const path = facts.path ?? '';
  const failedToFind = ['ENOENT', 'EINVAL', 'ENOTDIR', 'UNKNOWN'].includes(facts.code ?? '');
  return failedToFind && WINDOWS_PATH.test(path) && path.length >= WINDOWS_MAX_PATH;
}

/** "UNKNOWN" is what Node says when a share's server cannot be reached at all. */
function unreachableShare(facts: ErrorFacts): boolean {
  return facts.code === 'UNKNOWN' && UNC_PATH.test(facts.path ?? '');
}

/**
 * pdf-lib's own complaints about a file's structure. Its error classes all
 * report the name "Error", so the wording is the only thing that names them.
 */
const BROKEN_STRUCTURE: readonly RegExp[] = [
  /Expected instance of [\w ]+, but got instance of/,
  /Missing catalog \(ref=/,
  /due to corrupt page tree/,
  /Can't embed page with missing Contents/,
  /Unrecognized stream type:/,
  /PDFArray with \d+ elements to rectangle/,
];

function brokenStructure(facts: ErrorFacts): boolean {
  return BROKEN_STRUCTURE.some((pattern) => pattern.test(facts.text));
}

/** A malformed PDF trips pdf-lib's own type checks while it is being read. */
function brokeWhileParsing(facts: ErrorFacts): boolean {
  return facts.parsing && (/^TypeError\b/.test(facts.text) || brokenStructure(facts));
}

/** The file opened, and a tool then met a part of it that is not what a PDF must hold. */
function brokeInsideATool(facts: ErrorFacts): boolean {
  return !facts.parsing && brokenStructure(facts);
}

/** The table. Order matters: the first rule that matches wins. */
export const PLAIN_ERRORS: readonly PlainErrorRule[] = [
  {
    kind: 'pathTooLong',
    codes: ['ENAMETOOLONG'],
    patterns: [],
    when: tooLongForWindows,
    open: (file) =>
      `The location of ${file.object}, folders and all, is longer than ` +
      `${platformWords().pathLimit}. Move it to a folder nearer the top of the drive, or ` +
      'shorten its name, then open it again.',
    save: (file) =>
      `The location of ${file.object}, folders and all, is longer than ` +
      `${platformWords().pathLimit}. Use Save As with a shorter name, or a folder nearer the ` +
      'top of the drive.',
  },
  {
    kind: 'notFound',
    codes: ['ENOENT', 'ENOTDIR', 'ERR_FILE_NOT_FOUND'],
    patterns: [],
    open: (file) =>
      `${file.subject} could not be found. It may have been moved, renamed or deleted, or its ` +
      'drive may be disconnected. Find it and open it again.',
    save: (file) =>
      `The folder for ${file.object} could not be found. It may have been moved or deleted, or ` +
      'its drive may be disconnected. Use Save As to choose another folder.',
  },
  {
    kind: 'folder',
    codes: ['EISDIR'],
    patterns: [],
    open: (file) =>
      `${file.subject} is a folder, not a file. Open the folder in ${platformWords().fileManager} ` +
      'and pick the PDF inside it.',
    save: (file) =>
      `There is already a folder called ${file.object} there. Use Save As and give the file ` +
      'another name.',
  },
  {
    kind: 'busy',
    codes: ['EBUSY', 'ETXTBSY'],
    patterns: [/being used by another process/i],
    open: (file) =>
      `${file.subject} is open in another program, such as Word, Acrobat or Outlook. Close it ` +
      'there, then try again.',
    save: (file) =>
      `${file.subject} is open in another program, such as Word, Acrobat or Outlook. Close it ` +
      'there and save again, or use Save As to save a copy under a new name.',
  },
  {
    kind: 'noPermission',
    codes: ['EACCES', 'EPERM', 'EROFS', 'ERR_ACCESS_DENIED'],
    patterns: [],
    open: (file) =>
      `${PRODUCT_NAME} does not have permission to read ${file.object}. Copy it to your ` +
      'Documents folder and open the copy, or ask whoever manages that folder for access.',
    save: (file) =>
      `${PRODUCT_NAME} cannot save ${file.object} there. The file or its folder is read-only, or ` +
      'the file is open in another program. Use Save As to save it somewhere else, such as ' +
      'Documents.',
  },
  {
    kind: 'networkGone',
    codes: [
      'ENETUNREACH',
      'ENETDOWN',
      'EHOSTUNREACH',
      'EHOSTDOWN',
      'ETIMEDOUT',
      'ECONNRESET',
      'ECONNREFUSED',
      'EIO',
      'ENODEV',
      'ENXIO',
      'ESTALE',
    ],
    patterns: [],
    when: unreachableShare,
    open: (file) =>
      `The drive or network folder that holds ${file.object} is not responding. Check your ` +
      'connection to the office network or VPN, then try again.',
    save: (file) =>
      `The drive or network folder for ${file.object} is not responding. Check your connection ` +
      'to the office network or VPN, or use Save As to save it on this computer for now.',
  },
  {
    kind: 'diskFull',
    codes: ['ENOSPC', 'EDQUOT'],
    patterns: [],
    open: (file) =>
      `This computer is out of disk space, so ${file.object} could not be opened. Free some ` +
      'space, then try again.',
    save: (file) =>
      `There is not enough space on the drive to save ${file.object}. Free some space, or use ` +
      'Save As to save it on another drive.',
  },
  {
    kind: 'tooLarge',
    codes: ['ERR_FS_FILE_TOO_LARGE'],
    patterns: [/greater than 2 GiB/i, /Array buffer allocation failed/i],
    open: (file) =>
      `${file.subject} is too large for ${PRODUCT_NAME} to open (the limit is 2 GB). Split it ` +
      'into smaller files in the program that made it, then open each part.',
  },
  {
    // core's TooManyPagesError: its own sentence gives the count, this one names the file.
    kind: 'tooManyPages',
    codes: ['TOO_MANY_PAGES'],
    patterns: [],
    open: (file) =>
      `${file.subject} is over the limit of ${countOf(MAX_PAGES, 'page')} ${PRODUCT_NAME} ` +
      'can open. Split it into smaller files in the program that made it.',
  },
  {
    kind: 'emptyFile',
    codes: ['EMPTY_FILE'],
    // core's own wording ("The file is empty (0 bytes) – nothing to open."), not this row's.
    patterns: [/is empty \(0 bytes\) – nothing to/],
    open: (file) =>
      `${file.subject} is empty (0 bytes). It may not have finished copying or downloading. ` +
      'Get a fresh copy and open that.',
  },
  {
    kind: 'notPdf',
    codes: ['NOT_A_PDF'],
    patterns: [/No PDF header found/i],
    open: (file) =>
      `${file.subject} is not really a PDF, although its name ends in .pdf. Open it in the ` +
      'program that made it, or ask the sender for the PDF.',
  },
  {
    kind: 'locked',
    codes: ['PASSWORD_PROTECTED'],
    patterns: [/PasswordException/, /Incorrect Password/i, /No password given/i],
    open: (file) =>
      `${file.subject} is locked with a password, and ${PRODUCT_NAME} cannot open locked files ` +
      'yet. Ask the sender for a copy without the password.',
  },
  {
    kind: 'damaged',
    codes: ['DECRYPT_FAILED'],
    patterns: [
      /Failed to parse (PDF|invalid PDF object)/i,
      /Invalid PDF structure/i,
      /InvalidPDFException/,
      /Missing document catalog/i,
      /reports zero pages/i,
    ],
    when: brokeWhileParsing,
    open: (file) =>
      `${file.subject} is damaged and cannot be read. Ask the sender for a fresh copy.`,
  },
  {
    kind: 'damagedInside',
    codes: [],
    patterns: [],
    when: brokeInsideATool,
    open: (file) =>
      `${file.subject} is damaged in a way ${PRODUCT_NAME} cannot repair, so this tool could ` +
      'not work on it. Nothing was changed. Ask the sender for a fresh copy.',
  },
];
