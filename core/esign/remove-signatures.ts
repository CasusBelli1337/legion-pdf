/**
 * Takes the digital signatures out of a document that has been changed.
 *
 * A digital signature covers the exact bytes of the file it was made on. Every
 * edit here rewrites the file, so a signature carried across an edit is a
 * signature that fails in every reader – and the attorney finds out from
 * opposing counsel. This leaves an honest document instead: the signature
 * field stays, unsigned and ready to be signed again; the signature value, the
 * signed permissions (/Perms) and the stored certificates (/DSS) go.
 *
 * The signature's picture goes too. It usually reads "Digitally signed by ..."
 * and that would no longer be true of the page it sits on.
 *
 * Bytes with no signature in them come back as the very same array – nothing is
 * rewritten for a document that has nothing to remove.
 */

import { PDFName } from 'pdf-lib';
import type { PDFDict, PDFDocument } from 'pdf-lib';
import type { OpResult } from '@shared/types';
import type { SignatureRemoval } from '@shared/signed-pdf';
import { loadPdf, savePdf } from '../ops/pdf-io';
import {
  dictAt,
  hasSignedPermissions,
  signatureValueCount,
  signedFields,
  strayValueHolders,
} from './signed-pdf';

const name = (key: string): PDFName => PDFName.of(key);

/** Removes a box's drawn appearance. True when it had one. */
function clearPicture(widget: PDFDict): boolean {
  const had = widget.has(name('AP'));
  widget.delete(name('AP'));
  widget.delete(name('AS'));
  return had;
}

function clearCatalog(document: PDFDocument): boolean {
  const hadPermissions = hasSignedPermissions(document);
  document.catalog.delete(name('Perms'));
  // Certificates and revocation answers kept for checking signatures that are gone.
  document.catalog.delete(name('DSS'));
  // "Signatures exist / append only" would be a false statement about the result.
  dictAt(document, document.catalog.get(name('AcroForm')))?.delete(name('SigFlags'));
  return hadPermissions;
}

function clear(document: PDFDocument, bytes: Uint8Array): SignatureRemoval {
  const fields = signedFields(document, bytes);
  let picturesRemoved = 0;
  for (const signed of fields) {
    signed.field.delete(name('V'));
    for (const widget of signed.widgets) {
      if (clearPicture(widget) && signed.info.page !== null) picturesRemoved += 1;
    }
  }
  // A signed box the form no longer lists (pages pulled out of a signed file
  // bring theirs along) is still a stale signature in the bytes.
  for (const holder of strayValueHolders(document)) {
    holder.delete(name('V'));
    clearPicture(holder);
  }
  return {
    signatures: fields.map((signed) => signed.info),
    picturesRemoved,
    permissionsRemoved: clearCatalog(document),
  };
}

function hasAnything(document: PDFDocument, bytes: Uint8Array): boolean {
  return (
    signedFields(document, bytes).length > 0 ||
    strayValueHolders(document).length > 0 ||
    hasSignedPermissions(document)
  );
}

/** Proves it on the WRITTEN bytes: no signature value of any kind is left. */
async function assertUnsigned(bytes: Uint8Array, pages: number): Promise<void> {
  const written = await loadPdf(bytes, 'document without its signature');
  const left =
    signedFields(written, bytes).length +
    strayValueHolders(written).length +
    signatureValueCount(written) +
    (hasSignedPermissions(written) ? 1 : 0);
  if (left > 0) {
    throw new Error(
      'The digital signature could not be taken out of the changed document, so the change was not kept.'
    );
  }
  if (written.getPageCount() !== pages) {
    throw new Error(
      `Removing the digital signature changed the page count from ${pages} to ` +
        `${written.getPageCount()}, so the change was not kept.`
    );
  }
}

export async function removeSignatures(bytes: Uint8Array): Promise<OpResult<SignatureRemoval>> {
  const document = await loadPdf(bytes, 'document');
  const pages = document.getPageCount();
  if (!hasAnything(document, bytes)) {
    const detail = { signatures: [], picturesRemoved: 0, permissionsRemoved: false };
    return { bytes, pagesIn: pages, pagesOut: pages, detail };
  }
  const detail = clear(document, bytes);
  const written = await savePdf(document, 'document without its signature');
  await assertUnsigned(written, pages);
  return { bytes: written, pagesIn: pages, pagesOut: pages, detail };
}
