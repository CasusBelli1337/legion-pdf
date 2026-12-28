/**
 * What the attorney is told when Microsoft Office is not doing a conversion. On Windows that means
 * it is not installed. On a Mac it may well be: Legion PDF drives Office only on Windows, and
 * saying "not installed" to someone looking at Word in the Dock would be wrong.
 *
 * Every sentence ends in something to do: from Word, Excel or PowerPoint itself, Save As › PDF
 * gives the exact copy.
 */

import { herePlatform, type PlatformId } from '@shared/platform';
import { PRODUCT_NAME } from '@shared/product';

export type OfficeAppId = 'word' | 'excel' | 'powerpoint';

interface OfficeWords {
  /** Under the engine's name in the conversion list. */
  missing: Record<OfficeAppId, string>;
  /** When a file only that program could convert is opened. */
  advice: Record<OfficeAppId, string>;
  /** Why the built-in Word converter is doing the work. */
  builtinReason: string;
}

const ON_WINDOWS: OfficeWords = {
  missing: {
    word:
      'Microsoft Word is not installed on this computer, so Word documents open through the ' +
      'built-in converter instead.',
    excel: 'Microsoft Excel is not installed on this computer.',
    powerpoint: 'Microsoft PowerPoint is not installed on this computer.',
  },
  advice: {
    word:
      'Older Word files (.doc and .rtf) are converted by Microsoft Word, which is not installed on ' +
      'this computer. Save the file as .docx or as a PDF in a word processor, then open that ' +
      `copy. ${PRODUCT_NAME} converts .docx on its own.`,
    excel:
      'Spreadsheets are converted by Microsoft Excel, which is not installed on this computer. ' +
      'Save the sheet as a PDF from whatever program you have, then open that.',
    powerpoint:
      'Slide decks are converted by Microsoft PowerPoint, which is not installed on this computer. ' +
      'Save the deck as a PDF from whatever program you have, then open that.',
  },
  builtinReason: 'Microsoft Word is not installed on this computer, so Word documents are',
};

const ON_A_MAC: OfficeWords = {
  missing: {
    word: `${PRODUCT_NAME} does not use Microsoft Word on a Mac. Word documents open through the built-in converter instead.`,
    excel: `${PRODUCT_NAME} does not convert spreadsheets on a Mac.`,
    powerpoint: `${PRODUCT_NAME} does not convert slide decks on a Mac.`,
  },
  advice: {
    word:
      `On a Mac, ${PRODUCT_NAME} cannot convert older Word files (.doc and .rtf). Open the file in ` +
      'Word or Pages and save it as a PDF, then open that copy.',
    excel:
      `On a Mac, ${PRODUCT_NAME} cannot convert spreadsheets. Open the file in Excel or Numbers and ` +
      'save it as a PDF, then open that copy.',
    powerpoint:
      `On a Mac, ${PRODUCT_NAME} cannot convert slide decks. Open the file in PowerPoint or Keynote ` +
      'and save it as a PDF, then open that copy.',
  },
  builtinReason: 'On a Mac, Word documents are',
};

const WORDS: Readonly<Record<PlatformId, OfficeWords>> = { windows: ON_WINDOWS, mac: ON_A_MAC };

export function officeWords(platform: PlatformId = herePlatform()): OfficeWords {
  return WORDS[platform];
}
