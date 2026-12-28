/**
 * Pictures written into drawing instructions (BI … ID … EI), measured by the
 * dictionary they carry. The ceiling is 64 KB here, so a picture past it is a
 * dictionary that SAYS so over a few bytes of data; nothing large is built.
 */

import { describe, expect, it } from 'vitest';
import { jpeg } from './codec-headers.testkit';
import { inlinePicturesPastLimit } from './inline-images';

const LIMIT = 64 * 1024;

function instructions(...parts: Array<string | Uint8Array>): Uint8Array {
  return Buffer.concat(
    parts.map((part) => (typeof part === 'string' ? Buffer.from(part, 'latin1') : part))
  );
}

/** One picture: its dictionary, a few bytes of data, and EI. */
function picture(dictionary: string, data = '\x00\x01\x02'): string {
  return `q 9 0 0 9 0 0 cm\nBI ${dictionary} ID ${data}\nEI Q\n`;
}

function past(...parts: Array<string | Uint8Array>): boolean {
  return inlinePicturesPastLimit(instructions(...parts), LIMIT);
}

describe('inlinePicturesPastLimit: the dictionary', () => {
  it('lets an ordinary small picture through', () => {
    const text = 'BT /F1 12 Tf (Hello) Tj ET\n';
    expect(past(text, picture('/W 10 /H 10 /CS /RGB /BPC 8'))).toBe(false);
  });

  it('reads the abbreviated keys a picture written inline uses', () => {
    expect(past(picture('/W 1000 /H 1000 /CS /G /BPC 8'))).toBe(true);
  });

  it('reads the full keys too', () => {
    const full = '/Width 1000 /Height 1000 /ColorSpace /DeviceGray /BitsPerComponent 8';
    expect(past(picture(full))).toBe(true);
  });

  it('measures by components: 200 x 200 is past 64 KB in RGB, not in gray', () => {
    expect(past(picture('/W 200 /H 200 /CS /RGB /BPC 8'))).toBe(true);
    expect(past(picture('/W 200 /H 200 /CS /G /BPC 8'))).toBe(false);
    expect(past(picture('/W 200 /H 200 /CS /CMYK /BPC 8'))).toBe(true);
  });

  it('measures by depth: 16 bits a component counts twice 8', () => {
    expect(past(picture('/W 200 /H 200 /CS /G /BPC 16'))).toBe(true);
    expect(past(picture('/W 200 /H 200 /CS /G /BPC 1'))).toBe(false);
  });

  it('counts an indexed picture as one component, written short or long', () => {
    expect(past(picture('/W 200 /H 200 /CS [/I /RGB 1 <000000FFFFFF>] /BPC 8'))).toBe(false);
    expect(past(picture('/W 300 /H 300 /CS [/Indexed /DeviceRGB 1 (a\\)b)] /BPC 8'))).toBe(true);
  });

  it('counts a colour space named in the page resources as the widest', () => {
    expect(past(picture('/W 130 /H 130 /CS /CS0 /BPC 8'))).toBe(true);
  });

  it('measures a mask at one bit, whatever depth it states', () => {
    expect(past(picture('/IM true /W 700 /H 700 /BPC 8'))).toBe(false);
    expect(past(picture('/ImageMask true /W 800 /H 800'))).toBe(true);
  });

  it('steps over a decode-parameters dictionary and an array of filters', () => {
    const dictionary = '/W 1000 /H 1000 /CS /G /BPC 8 /F [/AHx /Fl] /DP [null << /Predictor 1 >>]';
    expect(past(picture(dictionary))).toBe(true);
  });
});

describe('inlinePicturesPastLimit: reading the instructions', () => {
  it('never takes BI inside a string or a comment for a picture', () => {
    expect(past('BT (BI /W 9999 /H 9999 /CS /G ID x EI) Tj ET\n')).toBe(false);
    expect(past('% BI /W 9999 /H 9999 /CS /G ID x EI\n0 0 m\n')).toBe(false);
    expect(past('BT <4249> Tj ET /BI 0 0 m\n')).toBe(false);
  });

  it('reads on past a small picture to a large one after it', () => {
    expect(past(picture('/W 10 /H 10 /CS /G'), picture('/W 1000 /H 1000 /CS /G'))).toBe(true);
  });

  it('treats what lies between ID and EI as picture data, even when it reads like a picture', () => {
    const data = 'BI /W 9999 /H 9999 /CS /G ID';
    expect(past(picture('/W 10 /H 10 /CS /G', data))).toBe(false);
  });

  it('gives up quietly on a dictionary that is not one', () => {
    expect(past('BI 12 /W 9999 ID x EI\n')).toBe(false);
    expect(past('BI /W [[[[[[[[[[[[[[[[[[[[[[[[[[[[[[ 1 ID x EI\n')).toBe(false);
    expect(past('BI /W 9999 /H 9999')).toBe(false);
  });

  it('is not slowed or thrown by a word megabytes long', () => {
    const long = `/${'A'.repeat(2_000_000)} 0 0 m\n`;
    expect(past(long, picture('/W 1000 /H 1000 /CS /G'))).toBe(true);
  });
});

describe('inlinePicturesPastLimit: a JPEG written inline', () => {
  it('holds it to its own header when that claims more than the dictionary', () => {
    const lying = jpeg({ width: 400, height: 400 });
    const dictionary = '/W 10 /H 10 /CS /RGB /BPC 8 /F /DCT';
    expect(past(`BI ${dictionary} ID `, lying, '\nEI\n')).toBe(true);
    const honest = jpeg({ width: 10, height: 10 });
    expect(past(`BI ${dictionary} ID `, honest, '\nEI\n')).toBe(false);
    expect(past(`BI /W 10 /H 10 /CS /RGB /F [/DCTDecode] ID `, lying, '\nEI\n')).toBe(true);
  });
});
