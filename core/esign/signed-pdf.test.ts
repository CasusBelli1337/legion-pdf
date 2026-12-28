import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName } from 'pdf-lib';
import { placeSignature } from '../stamps';
import { buildFillableForm } from './fillable-form';
import { removeSignatures } from './remove-signatures';
import { detectSignatures } from './signed-pdf';
import { buildSignedPdf, TEXT_FIELD_VALUE } from './signed-pdf.testkit';

const ASHFORD = { signer: 'Daniel R. Ashford', signedAt: "D:20261201153000-08'00'" };

/** Every object written out in the open, so a name hidden in a compressed stream still shows. */
async function plainText(bytes: Uint8Array): Promise<string> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  const plain = await document.save({ useObjectStreams: false, updateFieldAppearances: false });
  return Buffer.from(plain).toString('latin1');
}

describe('detectSignatures', () => {
  it('reads who signed, when, and where the picture is', async () => {
    const [signature, ...rest] = await detectSignatures(
      await buildSignedPdf({ signatures: [ASHFORD] })
    );
    expect(rest).toEqual([]);
    expect(signature).toEqual({
      kind: 'signature',
      signer: 'Daniel R. Ashford',
      signedAt: "D:20261201153000-08'00'",
      reason: 'I approve this document',
      fieldName: 'Signature1',
      page: 2,
      locksFields: false,
      intact: true,
    });
  });

  it('says so when the signature does not name its signer', async () => {
    const [signature] = await detectSignatures(await buildSignedPdf({ signatures: [{}] }));
    expect(signature?.signer).toBeNull();
    expect(signature?.signedAt).toBeNull();
  });

  it('finds a signature whose type and value sit on a parent field', async () => {
    const found = await detectSignatures(
      await buildSignedPdf({ signatures: [{ ...ASHFORD, inherited: true }] })
    );
    expect(found.map((signature) => signature.signer)).toEqual(['Daniel R. Ashford']);
    expect(found[0]?.page).toBe(2);
  });

  it('tells a certifying signature, a time stamp and an invisible one apart', async () => {
    const found = await detectSignatures(
      await buildSignedPdf({
        signatures: [
          { ...ASHFORD, certify: true },
          { signer: 'Priya Venkataraman', invisible: true },
          { timestamp: true, invisible: true },
        ],
      })
    );
    expect(found.map((signature) => signature.kind)).toEqual([
      'certification',
      'signature',
      'timestamp',
    ]);
    expect(found.map((signature) => signature.page)).toEqual([2, null, null]);
  });

  it('does not call an empty signature field signed', async () => {
    const bytes = await buildSignedPdf({ signatures: [{ unsigned: true }] });
    expect(await plainText(bytes)).toContain('/FT /Sig');
    expect(await detectSignatures(bytes)).toEqual([]);
  });

  it('reports a signature whose byte ranges no longer fit the file', async () => {
    const signed = await buildSignedPdf({ signatures: [ASHFORD] });
    const rewritten = await (
      await PDFDocument.load(signed, { updateMetadata: false })
    ).save({ updateFieldAppearances: false });
    const [signature] = await detectSignatures(rewritten);
    expect(signature?.signer).toBe('Daniel R. Ashford');
    expect(signature?.intact).toBe(false);
  });
});

describe("Legion PDF's own signing features", () => {
  const PNG_1X1 = Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64'
    )
  );

  it("placing the attorney's signature picture is not a digital signature", async () => {
    const plain = await PDFDocument.create();
    plain.addPage([612, 792]);
    const stamped = await placeSignature(await plain.save(), {
      png: PNG_1X1,
      page: 1,
      at: { x: 72, y: 72 },
      widthPt: 120,
      heightPt: 40,
    });
    expect(await detectSignatures(stamped.bytes)).toEqual([]);
    const text = await plainText(stamped.bytes);
    expect(text).not.toContain('/ByteRange');
    expect(text).not.toContain('/Sig ');
  });

  it('a fillable copy for Acrobat has no signature field and no signature', async () => {
    const plain = await PDFDocument.create();
    plain.addPage([612, 792]);
    const fillable = await buildFillableForm(await plain.save(), {
      signers: [{ id: 's1', name: 'Marisol Quintero', email: 'marisol@example.com' }],
      fields: [
        {
          id: 'f1',
          kind: 'signature',
          signerId: 's1',
          page: 1,
          rect: { x: 72, y: 72, width: 160, height: 40 },
          required: true,
        },
        {
          id: 'f2',
          kind: 'name',
          signerId: 's1',
          page: 1,
          rect: { x: 72, y: 140, width: 160, height: 20 },
          required: true,
        },
      ],
    });
    expect(await detectSignatures(fillable.bytes)).toEqual([]);
    expect(await plainText(fillable.bytes)).not.toContain('/FT /Sig');
  });
});

describe('removeSignatures', () => {
  it('hands unsigned bytes back as the very same array', async () => {
    const bytes = await buildSignedPdf({ signatures: [{ unsigned: true }] });
    const result = await removeSignatures(bytes);
    expect(result.bytes).toBe(bytes);
    expect(result.detail.signatures).toEqual([]);
  });

  it('leaves no signature value, byte range or signed permission in the saved bytes', async () => {
    const signed = await buildSignedPdf({
      pages: 3,
      signatures: [
        { ...ASHFORD, certify: true },
        { signer: 'Priya Venkataraman', inherited: true },
      ],
    });
    const before = await plainText(signed);
    expect(before).toContain('/ByteRange');
    expect(before).toContain('/DocMDP');

    const result = await removeSignatures(signed);
    const after = await plainText(result.bytes);
    for (const gone of ['/ByteRange', '/DocMDP', '/Perms', '/SigFlags', '/adbe.pkcs7.detached']) {
      expect(after).not.toContain(gone);
    }
    expect(after).not.toContain('Daniel R. Ashford');
    expect(after).not.toContain('Digitally signed by');
    expect(await detectSignatures(result.bytes)).toEqual([]);
    expect(result.pagesIn).toBe(3);
    expect(result.pagesOut).toBe(3);
    expect(result.detail.signatures.map((signature) => signature.signer)).toEqual([
      'Daniel R. Ashford',
      'Priya Venkataraman',
    ]);
    expect(result.detail.picturesRemoved).toBe(2);
    expect(result.detail.permissionsRemoved).toBe(true);
  });

  it('keeps the signature field, unsigned, and every other field as it was', async () => {
    const result = await removeSignatures(await buildSignedPdf({ signatures: [ASHFORD] }));
    const document = await PDFDocument.load(result.bytes);
    const form = document.getForm();
    expect(form.getTextField('client_name').getText()).toBe(TEXT_FIELD_VALUE);
    const signature = form.getSignature('Signature1');
    expect(signature.acroField.dict.has(PDFName.of('V'))).toBe(false);
    expect(signature.acroField.dict.has(PDFName.of('AP'))).toBe(false);
    expect(document.getPageCount()).toBe(2);
  });

  it('takes out usage rights that no signature field points at', async () => {
    const result = await removeSignatures(
      await buildSignedPdf({ signatures: [], usageRights: true })
    );
    expect(result.detail.signatures).toEqual([]);
    expect(result.detail.permissionsRemoved).toBe(true);
    const after = await plainText(result.bytes);
    expect(after).not.toContain('/UR3');
    expect(after).not.toContain('/ByteRange');
  });

  it('clears a stale signature left behind once an edit has rewritten the file', async () => {
    const signed = await buildSignedPdf({ signatures: [ASHFORD] });
    const edited = await PDFDocument.load(signed, { updateMetadata: false });
    edited.catalog.set(PDFName.of('EditedAfterSigning'), PDFName.of('Yes'));
    const stale = await edited.save({ updateFieldAppearances: false });
    expect(await plainText(stale)).toContain('/ByteRange');

    const result = await removeSignatures(stale);
    expect(await plainText(result.bytes)).not.toContain('/ByteRange');
    expect(await plainText(result.bytes)).toContain('/EditedAfterSigning');
    expect(result.detail.signatures[0]?.signer).toBe('Daniel R. Ashford');
  });
});
