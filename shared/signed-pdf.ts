/**
 * What Legion PDF knows about a document's digital signatures – the kind made
 * with a certificate, which only holds for the exact bytes that were signed.
 * (A picture of a handwritten signature placed on a page is not one of these.)
 *
 * Read in core/esign/signed-pdf.ts, carried over `file:signatures`, worded in
 * src/features/signed/signed-messages.ts.
 */

export type PdfSignatureKind =
  /** An ordinary approval signature. */
  | 'signature'
  /** A certifying signature: the author fixed what may still change (DocMDP). */
  | 'certification'
  /** A document time stamp – proof of when, with no person behind it. */
  | 'timestamp';

export interface PdfSignature {
  kind: PdfSignatureKind;
  /** The signature's own /Name. Null when the file does not say who signed. */
  signer: string | null;
  /** The signing time exactly as the file records it ("D:20261201153000-08'00'"), or null. */
  signedAt: string | null;
  reason: string | null;
  /** The form field holding the signature, when it has a name. */
  fieldName: string | null;
  /** 1-based page that shows the signature's picture; null when it has none. */
  page: number | null;
  /** True when signing also locked form fields (FieldMDP or a /Lock dictionary). */
  locksFields: boolean;
  /**
   * False when the signed byte ranges no longer line up with the file – it was
   * rewritten after signing, so the signature cannot verify anywhere. This is a
   * layout check only; nothing here verifies the cryptography.
   */
  intact: boolean;
}

/** What taking the signatures out of a changed document removed. */
export interface SignatureRemoval {
  signatures: PdfSignature[];
  /** Signature pictures ("Digitally signed by ...") taken off the pages. */
  picturesRemoved: number;
  /** True when the document's signed permissions (/Perms: DocMDP, usage rights) went too. */
  permissionsRemoved: boolean;
  /**
   * True when they went on open, not after an edit: the file was password-protected
   * (encrypted), and unlocking it to open rewrites it, which no signature survives.
   */
  unlocked?: boolean;
}

/** The state of one open document, for the bytes it holds right now. */
export interface SignatureStatus {
  /** Signatures in the document as it stands. Empty means not digitally signed. */
  signatures: PdfSignature[];
  /** Set once a change made in Legion PDF took the document's signatures out. */
  removed: SignatureRemoval | null;
}

export const NOT_SIGNED: SignatureStatus = { signatures: [], removed: null };
