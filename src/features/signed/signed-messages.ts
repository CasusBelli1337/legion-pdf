/**
 * Every sentence Legion PDF says about a digitally signed document – the notice
 * above the page, the question asked once a change has removed the signature,
 * and the receipt. Plain functions over what the file says, so each wording is
 * pinned by a test.
 */

import type { PdfSignature, SignatureRemoval } from '@shared/signed-pdf';

function listOf(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1) ?? ''}`;
}

/** "Daniel R. Ashford and one that does not say who signed", or null when no signature names anyone. */
function signers(signatures: readonly PdfSignature[]): string | null {
  const people = signatures.filter((signature) => signature.kind !== 'timestamp');
  const names = [...new Set(people.flatMap((signature) => signature.signer ?? []))];
  if (names.length === 0) return null;
  const unnamed = people.filter((signature) => signature.signer === null).length;
  if (unnamed === 0) return listOf(names);
  const rest = unnamed === 1 ? 'one more that is not named' : `${unnamed} more that are not named`;
  return listOf([...names, rest]);
}

const by = (signatures: readonly PdfSignature[]): string => {
  const who = signers(signatures);
  return who === null ? '' : ` by ${who}`;
};

/** What the document carries, as a noun phrase: "a digital signature by ...". */
export function signatureNoun(signatures: readonly PdfSignature[]): string {
  const people = signatures.filter((signature) => signature.kind !== 'timestamp');
  if (people.length === 0) return 'a digital time stamp';
  if (people.some((signature) => signature.kind === 'certification') && people.length === 1) {
    return `a certifying signature${by(people)}`;
  }
  if (people.length === 1) return `a digital signature${by(people)}`;
  return `${people.length} digital signatures${by(people)}`;
}

function signedSentence(signatures: readonly PdfSignature[]): string {
  const people = signatures.filter((signature) => signature.kind !== 'timestamp');
  const [only] = people;
  if (only === undefined) return 'This PDF carries a digital time stamp.';
  const unnamed = signers(people) === null ? ' The file does not say by whom.' : '';
  if (people.length > 1) return `This PDF carries ${signatureNoun(people)}.${unnamed}`;
  if (only.kind === 'certification') {
    return `This PDF is certified${by(people)} – signed by its author to show it has not been changed.${unnamed}`;
  }
  return `This PDF is digitally signed${by(people)}.${unnamed}`;
}

/** What changing the document does to it – or that it is already too late. */
export function signedWarning(signatures: readonly PdfSignature[]): string {
  const several = signatures.length > 1;
  if (signatures.some((signature) => !signature.intact)) {
    const fails = several ? 'the signatures no longer check' : 'the signature no longer checks';
    return `The file was changed after it was signed, so ${fails} out in any PDF reader.`;
  }
  return `Changing and saving it will break the ${several ? 'signatures' : 'signature'}.`;
}

/** The notice that stays above a signed document. */
export function signedNotice(signatures: readonly PdfSignature[]): string {
  return `${signedSentence(signatures)} ${signedWarning(signatures)}`;
}

function pictureSentence(removal: SignatureRemoval): string {
  if (removal.picturesRemoved === 0) return '';
  const pages = [...new Set(removal.signatures.flatMap((signature) => signature.page ?? []))];
  const where = pages.length === 1 ? ` on page ${pages[0]}` : '';
  return removal.picturesRemoved === 1
    ? ` The signature's picture${where} was removed too, so the page does not look signed.`
    : ' The pictures of the signatures were removed too, so the pages do not look signed.';
}

/** Why the signature went: an edit, or unlocking a password-protected file to open it. */
function because(removal: SignatureRemoval): string {
  return removal.unlocked === true
    ? 'because the file is password-protected and had to be unlocked to open it'
    : 'because the document changed';
}

/** The receipt: what happened to the signature once the document changed. */
export function removedNotice(removal: SignatureRemoval): string {
  const noun = signatureNoun(removal.signatures).replace(/^an? /, '');
  const several = /^\d/.test(noun);
  const subject = several ? `The ${noun} were` : `The ${noun} was`;
  return `${subject} removed ${because(removal)}.${pictureSentence(removal)}`;
}

export const ON_DISK_NOTE = 'The file on disk is still the signed one until you save over it.';

/**
 * The notice above a document whose signature went. Once it differs from the
 * file on disk – after a change, or from the start when the file was unlocked to
 * open – it also says the file on disk is still the signed one.
 */
export function removedBanner(
  removal: SignatureRemoval,
  session: { dirty: boolean; filePath: string | null }
): string {
  const differs = session.dirty || removal.unlocked === true;
  const onDisk = differs && session.filePath !== null ? ` ${ON_DISK_NOTE}` : '';
  return `${removedNotice(removal)}${onDisk}`;
}

export type SignedAsk = 'change' | 'save';

const ASK_HEADING: Record<SignedAsk, string> = {
  change: 'This change removes the digital signature',
  save: 'Saving replaces the signed file',
};

/** The dialog's heading. A file unlocked to open lost its signature before any change. */
export function askHeading(ask: SignedAsk, removal: SignatureRemoval): string {
  if (ask === 'change' && removal.unlocked === true) {
    return 'The digital signature cannot be kept';
  }
  return ASK_HEADING[ask];
}

/** Why: said once, in the dialog, in terms an attorney can repeat to a client. */
export function askExplanation(removal: SignatureRemoval): string {
  const opened =
    removal.unlocked === true
      ? ' It is also password-protected, and opening it meant unlocking it, which rewrites the file.'
      : '';
  const copy = removal.unlocked === true ? 'the copy open here' : 'your changed copy';
  return (
    `This PDF came with ${signatureNoun(removal.signatures)}.${opened} A digital signature only ` +
    `holds for the file exactly as it was signed. It has been taken out of ${copy}, rather ` +
    `than left in broken.${pictureSentence(removal)}`
  );
}

export const SAVE_COPY_LABEL = 'Save a copy';
/** The go-ahead button, named for what it does: a Save writes over the signed file. */
export const ANYWAY_LABEL: Record<SignedAsk, string> = {
  change: 'Change anyway',
  save: 'Save anyway',
};

export const SAVE_COPY_NOTE =
  'Save a copy keeps the signed file as it is and saves this version in a new file.';

const ASK_CANCEL_NOTE: Record<SignedAsk, string> = {
  change: 'Cancel takes this change back. The PDF stays signed.',
  save: 'Cancel saves nothing. The signed file on disk stays as it is.',
};

/** What Cancel does. A file unlocked to open is signed only on disk, so that is what stays signed. */
export function askCancelNote(ask: SignedAsk, removal: SignatureRemoval): string {
  if (ask === 'change' && removal.unlocked === true) {
    return 'Cancel takes this change back. The file on disk stays signed.';
  }
  return ASK_CANCEL_NOTE[ask];
}

export const CHANGE_TAKEN_BACK = 'Nothing was changed. The PDF is still digitally signed.';

/** The footer line after Cancel took a change back. */
export function takenBackLine(removal: SignatureRemoval): string {
  return removal.unlocked === true
    ? 'Nothing was changed. The file on disk is still digitally signed.'
    : CHANGE_TAKEN_BACK;
}
