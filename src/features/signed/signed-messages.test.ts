import { describe, expect, it } from 'vitest';
import type { PdfSignature, SignatureRemoval } from '@shared/signed-pdf';
import * as messages from './signed-messages';
import {
  ANYWAY_LABEL,
  CHANGE_TAKEN_BACK,
  ON_DISK_NOTE,
  askCancelNote,
  askExplanation,
  askHeading,
  removedBanner,
  removedNotice,
  signedNotice,
  takenBackLine,
} from './signed-messages';

function signature(overrides: Partial<PdfSignature> = {}): PdfSignature {
  return {
    kind: 'signature',
    signer: 'Daniel R. Ashford',
    signedAt: "D:20261201153000-08'00'",
    reason: null,
    fieldName: 'Signature1',
    page: 2,
    locksFields: false,
    intact: true,
    ...overrides,
  };
}

const removal = (overrides: Partial<SignatureRemoval> = {}): SignatureRemoval => ({
  signatures: [signature()],
  picturesRemoved: 1,
  permissionsRemoved: false,
  ...overrides,
});

describe('the notice above a signed document', () => {
  it('names the signer', () => {
    expect(signedNotice([signature()])).toBe(
      'This PDF is digitally signed by Daniel R. Ashford. Changing and saving it will break the signature.'
    );
  });

  it('says so when the file does not name the signer', () => {
    expect(signedNotice([signature({ signer: null })])).toBe(
      'This PDF is digitally signed. The file does not say by whom. ' +
        'Changing and saving it will break the signature.'
    );
  });

  it('counts several signatures and lists who is named', () => {
    const several = [
      signature(),
      signature({ signer: 'Priya Venkataraman' }),
      signature({ signer: null }),
    ];
    expect(signedNotice(several)).toBe(
      'This PDF carries 3 digital signatures by Daniel R. Ashford, Priya Venkataraman and ' +
        'one more that is not named. Changing and saving it will break the signatures.'
    );
  });

  it('explains a certified document', () => {
    expect(signedNotice([signature({ kind: 'certification' })])).toBe(
      'This PDF is certified by Daniel R. Ashford – signed by its author to show it has not ' +
        'been changed. Changing and saving it will break the signature.'
    );
  });

  it('does not pass a time stamp off as a person', () => {
    expect(signedNotice([signature({ kind: 'timestamp', signer: null })])).toBe(
      'This PDF carries a digital time stamp. Changing and saving it will break the signature.'
    );
  });

  it('does not warn about breaking a signature that is already broken', () => {
    expect(signedNotice([signature({ intact: false })])).toBe(
      'This PDF is digitally signed by Daniel R. Ashford. The file was changed after it was ' +
        'signed, so the signature no longer checks out in any PDF reader.'
    );
  });
});

describe('the receipt once a change removed the signature', () => {
  it('says whose signature went, and that its picture went with it', () => {
    expect(removedNotice(removal())).toBe(
      'The digital signature by Daniel R. Ashford was removed because the document changed. ' +
        "The signature's picture on page 2 was removed too, so the page does not look signed."
    );
  });

  it('says nothing about a picture an invisible signature never had', () => {
    const invisible = removal({ signatures: [signature({ page: null })], picturesRemoved: 0 });
    expect(removedNotice(invisible)).toBe(
      'The digital signature by Daniel R. Ashford was removed because the document changed.'
    );
  });

  it('speaks in the plural for several', () => {
    const two = removal({
      signatures: [signature(), signature({ signer: 'Priya Venkataraman', page: 3 })],
      picturesRemoved: 2,
    });
    expect(removedNotice(two)).toBe(
      'The 2 digital signatures by Daniel R. Ashford and Priya Venkataraman were removed because ' +
        'the document changed. The pictures of the signatures were removed too, so the pages do ' +
        'not look signed.'
    );
  });

  it('gives the reason in the question', () => {
    expect(askExplanation(removal())).toBe(
      'This PDF came with a digital signature by Daniel R. Ashford. A digital signature only ' +
        'holds for the file exactly as it was signed. It has been taken out of your changed ' +
        "copy, rather than left in broken. The signature's picture on page 2 was removed too, so " +
        'the page does not look signed.'
    );
  });
});

describe('a password-protected signed PDF, unlocked to open', () => {
  const unlocked = (): SignatureRemoval => removal({ unlocked: true });

  it('says the signature went because the file had to be unlocked, not because of a change', () => {
    expect(removedNotice(unlocked())).toBe(
      'The digital signature by Daniel R. Ashford was removed because the file is ' +
        "password-protected and had to be unlocked to open it. The signature's picture on page 2 " +
        'was removed too, so the page does not look signed.'
    );
  });

  it('asks without claiming the change removed it', () => {
    expect(askHeading('change', unlocked())).toBe('The digital signature cannot be kept');
    expect(askHeading('save', unlocked())).toBe('Saving replaces the signed file');
    expect(askHeading('change', removal())).toBe('This change removes the digital signature');
    expect(askExplanation(unlocked())).toContain(
      'It is also password-protected, and opening it meant unlocking it, which rewrites the file.'
    );
    expect(askExplanation(unlocked())).toContain('taken out of the copy open here');
  });

  it('says Cancel keeps the file on disk signed, since the open copy no longer is', () => {
    expect(askCancelNote('change', unlocked())).toBe(
      'Cancel takes this change back. The file on disk stays signed.'
    );
    expect(askCancelNote('change', removal())).toBe(
      'Cancel takes this change back. The PDF stays signed.'
    );
    expect(takenBackLine(unlocked())).toBe(
      'Nothing was changed. The file on disk is still digitally signed.'
    );
    expect(takenBackLine(removal())).toBe(CHANGE_TAKEN_BACK);
  });

  it('names the go-ahead for what it does', () => {
    expect(ANYWAY_LABEL).toEqual({ change: 'Change anyway', save: 'Save anyway' });
  });

  it('says the file on disk is still signed before anything is changed', () => {
    const clean = { dirty: false, filePath: 'C:\\Matters\\Settlement.pdf' };
    expect(removedBanner(unlocked(), clean)).toContain(ON_DISK_NOTE);
    expect(removedBanner(removal(), clean)).not.toContain(ON_DISK_NOTE);
    expect(removedBanner(removal(), { ...clean, dirty: true })).toContain(ON_DISK_NOTE);
  });
});

describe('house style', () => {
  it('uses a spaced en dash, never an em dash, in every sentence', () => {
    const fixed = Object.values(messages).flatMap((value) => {
      if (typeof value === 'string') return [value];
      return typeof value === 'object' ? Object.values(value as Record<string, string>) : [];
    });
    const built = [signedNotice([signature({ kind: 'certification' })]), removedNotice(removal())];
    for (const sentence of [...fixed, ...built]) expect(sentence).not.toContain('—');
  });
});
