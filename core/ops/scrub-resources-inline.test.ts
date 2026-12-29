import { describe, expect, it } from 'vitest';
import { tokensSteppingImages, type ComponentsOf } from './scrub-resources-inline';
import { nameReadings, namesInContent } from './scrub-resources-names';

const latin1 = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, 'latin1'));
const noSpaces: ComponentsOf = () => undefined;

/** The XObject names a stream draws, or null when it cannot be read. */
function drawn(
  content: Uint8Array | string,
  componentsOf: ComponentsOf = noSpaces
): string[] | null {
  const bytes = typeof content === 'string' ? latin1(content) : content;
  const names = namesInContent(bytes, componentsOf);
  return names === null ? null : [...(names.used.get('XObject') ?? [])].sort();
}

/** Bytes that look like compressed data: high bytes, stray parens, a fake `EI` in the middle. */
function binaryWithFakeEnd(): Uint8Array {
  const junk = (seed: number): number[] =>
    Array.from({ length: 300 }, (_unused, index) => (index * 37 + seed) % 256);
  return Uint8Array.from([...junk(3), 0x20, 0x45, 0x49, 0x20, 0x28, 0xff, 0xfe, ...junk(11)]);
}

function concat(...parts: (string | Uint8Array)[]): Uint8Array {
  return Uint8Array.from(
    parts.flatMap((part) => [...(typeof part === 'string' ? latin1(part) : part)])
  );
}

describe('tokensSteppingImages – where an inline image ends', () => {
  it('steps over uncompressed data by its exact size, fake EI and "(" included', () => {
    const content = 'BI /W 8 /H 1 /CS /G /BPC 8 ID ( EI (((\nEI\n/After Do';
    expect(drawn(content)).toEqual(['After']);
  });

  it('sizes a picture in a colour space resource by asking for its components', () => {
    const content = 'BI /W 2 /H 1 /CS /CS0 /BPC 8 ID ((((((\nEI /After Do';
    expect(drawn(content, () => 3)).toEqual(['After']);
    expect(drawn(content)).toBeNull();
  });

  it('sizes a stencil mask at one bit per sample, rows rounded up to whole bytes', () => {
    expect(drawn('BI /IM true /W 10 /H 2 ID ((((\nEI /After Do')).toEqual(['After']);
  });

  it('uses a declared length', () => {
    expect(drawn('BI /W 9 /H 9 /CS /G /BPC 8 /L 4 ID ( EI\nEI /After Do')).toEqual(['After']);
  });

  it('ends ASCIIHex data at its ">" and ASCII85 data at its "~>", even past a fake EI', () => {
    expect(drawn('BI /W 2 /H 1 /CS /G /BPC 8 /F /AHx ID 2829>\nEI /After Do')).toEqual(['After']);
    expect(drawn('BI /W 9 /H 1 /CS /G /BPC 8 /F /A85 ID 9jqo( EI (Bl~>\nEI /After Do')).toEqual([
      'After',
    ]);
  });

  it('ends compressed data at the first EI that drawing instructions follow', () => {
    const content = concat(
      'BI /W 300 /H 2 /CS /G /BPC 8 /F /Fl ID ',
      binaryWithFakeEnd(),
      '\nEI\nQ q 1 0 0 1 0 0 cm /After Do Q'
    );
    expect(drawn(content)).toEqual(['After']);
  });

  it('reads a nested /DecodeParms dictionary as one value', () => {
    const content = concat(
      'BI /W 8 /H 1 /CS /G /BPC 1 /F /CCF /DP << /K -1 /Columns 8 >> ID ',
      binaryWithFakeEnd(),
      '\nEI Q /After Do'
    );
    expect(drawn(content)).toEqual(['After']);
  });

  it('reads two inline images back to back', () => {
    const content = concat(
      'q BI /W 300 /H 2 /CS /G /BPC 8 /F /Fl ID ',
      binaryWithFakeEnd(),
      '\nEI Q q BI /W 2 /H 1 /CS /G /BPC 8 ID ((\nEI Q /After Do'
    );
    const stepped = tokensSteppingImages(content, noSpaces);
    expect(stepped?.inlineImages).toBe(2);
    expect(drawn(content)).toEqual(['After']);
  });

  it('refuses compressed data no drawing instructions follow', () => {
    const content = concat('BI /W 300 /H 2 /CS /G /BPC 8 /F /Fl ID ', binaryWithFakeEnd());
    expect(drawn(content)).toBeNull();
  });

  it('refuses a picture whose size does not match its data', () => {
    expect(drawn('BI /W 3 /H 1 /CS /G /BPC 8 ID ((((\nEI /After Do')).toBeNull();
  });

  it('refuses BI without ID, ID without BI, and ID not followed by white space', () => {
    expect(drawn('BI /W 1 /H 1 /CS /G /BPC 8 /After Do')).toBeNull();
    expect(drawn('ID ( EI /After Do')).toBeNull();
    expect(drawn('BI /W 1 /H 1 /CS /G /BPC 8 ID(\nEI /After Do')).toBeNull();
  });

  it('reads a long stream with many pictures in one pass, not one pass per picture', () => {
    const picture = 'q BI /W 40 /H 1 /CS /G /BPC 8 ID ' + '('.repeat(40) + '\nEI Q\n';
    const content = latin1(picture.repeat(4000) + '/After Do');
    const started = performance.now();
    expect(tokensSteppingImages(content, noSpaces)?.inlineImages).toBe(4000);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('namesInContent – which operators name which resources', () => {
  it('takes a tag, or a name inside a property list written on the spot, for no resource', () => {
    const content =
      '/Span /Span BDC EMC /Span /Safe BDC EMC /Tag << /Secret /Other >> DP /OC /L1 % >>\n BDC';
    const names = namesInContent(latin1(content), noSpaces);
    expect([...(names?.used.get('Properties') ?? [])]).toEqual(['Span', 'Safe', 'L1']);
  });

  it('files every resource-naming operator under its category', () => {
    const content = [
      '/GS1 gs /CS1 cs /CS2 CS /Pattern cs /P1 scn 0.5 /P2 SCN /Sh1 sh',
      'BT /F1 12 Tf (x) Tj ET /Im1 Do /OC /L1 BDC EMC /Tag /Props DP /Span BMC EMC',
    ].join('\n');
    const names = namesInContent(latin1(content), noSpaces);
    const used = Object.fromEntries(
      [...(names?.used ?? [])].map(([category, set]) => [category, [...set].sort()])
    );
    expect(used).toEqual({
      ExtGState: ['GS1'],
      ColorSpace: ['CS1', 'CS2', 'Pattern'],
      Pattern: ['P1', 'P2'],
      Shading: ['Sh1'],
      Font: ['F1'],
      XObject: ['Im1'],
      Properties: ['L1', 'Props'],
    });
    expect(names?.inlineImages).toBe(false);
  });

  it('reads a name both the way pdf-lib keys it and the standard way', () => {
    expect(nameReadings('Im#4Beep')).toEqual(['ImKeep']);
    expect(nameReadings('Im#2dk')).toEqual(['Im#2dk', 'Im-k']);
  });
});
