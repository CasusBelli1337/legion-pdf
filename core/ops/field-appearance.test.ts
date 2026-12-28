import { PDFDocument, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from 'pdf-lib';
import type { PDFTextField } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fillFormFields } from './fill-form';

const DA = PDFName.of('DA');
const STATEMENT = 'The pumps were inspected twice.\nThe orchard was not watered in April.';

interface BoxOptions {
  /** The field's own font setting; undefined leaves it to the parent or the form. */
  setting?: string;
  formSetting?: string;
  height?: number;
}

/** A form with one box of several lines, `statement`, set up as `options` says. */
async function statementForm(options: BoxOptions): Promise<Uint8Array> {
  const document = await PDFDocument.create({ updateMetadata: false });
  const page = document.addPage([612, 792]);
  const form = document.getForm();
  const field = form.createTextField('statement');
  field.enableMultiline();
  field.addToPage(page, {
    x: 72,
    y: 500,
    width: 300,
    height: options.height ?? 90,
    borderWidth: 0,
  });
  const blank = form.createTextField('blank');
  blank.enableMultiline();
  blank.addToPage(page, { x: 72, y: 300, width: 300, height: 90 });
  form.updateFieldAppearances();
  for (const item of [field, blank]) {
    for (const { dict } of [item.acroField, ...item.acroField.getWidgets()]) {
      dict.delete(DA);
      dict.delete(PDFName.of('AP'));
    }
    if (options.setting !== undefined) {
      item.acroField.dict.set(DA, PDFString.of(options.setting));
    }
  }
  form.acroForm.dict.set(DA, PDFString.of(options.formSetting ?? '/Helv 0 Tf 0 g'));
  return document.save({ updateFieldAppearances: false });
}

interface Drawing {
  size: number;
  lines: number;
  setting: string | undefined;
}

async function textField(bytes: Uint8Array, name: string): Promise<PDFTextField> {
  const document = await PDFDocument.load(bytes, { updateMetadata: false });
  return document.getForm().getTextField(name);
}

/** What the field's box is drawn with, as the drawing instructions themselves. */
function drawnBy(field: PDFTextField): string {
  const stream = field.doc.context.lookup(
    field.acroField.getWidgets()[0]?.getAppearances()?.normal
  );
  if (!(stream instanceof PDFRawStream)) throw new Error(`${field.getName()} has no drawing`);
  return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1');
}

async function drawingOf(bytes: Uint8Array, name = 'statement'): Promise<Drawing> {
  const field = await textField(bytes, name);
  const drawn = drawnBy(field);
  const [widget] = field.acroField.getWidgets();
  return {
    size: Number(/\/\S+ ([\d.]+) Tf/.exec(drawn)?.[1]),
    lines: drawn.match(/ Tj/g)?.length ?? 0,
    setting: widget?.getDefaultAppearance() ?? field.acroField.getDefaultAppearance(),
  };
}

const fill = async (bytes: Uint8Array, value: string): Promise<Uint8Array> =>
  (await fillFormFields(bytes, { values: [{ name: 'statement', value }] })).bytes;

describe('an auto-size box of several lines', () => {
  it('is set at 12 points, every line showing, not in the largest letters that fill it', async () => {
    const drawn = await drawingOf(
      await fill(await statementForm({ setting: '/Helv 0 Tf 0 g' }), STATEMENT)
    );
    expect(drawn).toMatchObject({ size: 12, lines: 2 });
  });

  it('goes smaller to fit a long answer', async () => {
    const long = Array.from({ length: 12 }, (_, i) => `Line ${i + 1} of the answer`).join('\n');
    const { size, lines } = await drawingOf(await fill(await statementForm({}), long));
    expect(lines).toBe(12);
    expect(size).toBeLessThan(7);
    expect(size).toBeGreaterThanOrEqual(4);
  });

  it('is still auto-size afterwards, the blank box beside it too', async () => {
    const once = await fill(await statementForm({ setting: '/Helv 0 Tf 0 g' }), 'Short.');
    expect((await drawingOf(once)).setting).toBe('/Helv 0 Tf 0 g');
    expect((await drawingOf(once, 'blank')).setting).toBe('/Helv 0 Tf 0 g');
    expect(await drawingOf(await fill(once, STATEMENT))).toMatchObject({ size: 12, lines: 2 });
  });
});

describe('a box with a size of its own', () => {
  it('keeps a stated size', async () => {
    const drawn = await drawingOf(
      await fill(await statementForm({ setting: '/Helv 9 Tf 0 g' }), STATEMENT)
    );
    expect(drawn).toEqual({ size: 9, lines: 2, setting: '/Helv 9 Tf 0 g' });
  });

  it('takes the size the form states when the field states none', async () => {
    const bytes = await statementForm({ formSetting: '/Helv 9 Tf 0 g' });
    expect(await drawingOf(await fill(bytes, STATEMENT))).toMatchObject({
      size: 9,
      setting: undefined,
    });
  });

  it('reads a leftover 78 points as auto-size, and says so in the file', async () => {
    const bytes = await statementForm({ setting: '/Helv 78 Tf 0 g' });
    expect(await drawingOf(await fill(bytes, STATEMENT))).toEqual({
      size: 12,
      lines: 2,
      setting: '/Helv 0 Tf 0 g',
    });
  });

  it('sits a single line inside a box too low for a hung one, and stays a several-line field', async () => {
    const bytes = await fill(
      await statementForm({ setting: '/Helv 9 Tf 0 g', height: 10.2 }),
      'Ashford Orchards, LLC'
    );
    const field = await textField(bytes, 'statement');
    expect(field.isMultiline()).toBe(true);
    const drawn = drawnBy(field);
    // The baseline: below the box's floor plus a comma's tail, the tail is cut off.
    const baseline = Number(/1 0 0 1 \S+ (-?[\d.]+) Tm/.exec(drawn)?.[1]);
    expect(baseline).toBeGreaterThan(1.5);
  });
});
